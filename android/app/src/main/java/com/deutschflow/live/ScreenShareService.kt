package com.deutschflow.live

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.util.Log
import android.view.WindowManager
import androidx.core.app.NotificationCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpParameters
import org.webrtc.RtpSender
import org.webrtc.ScreenCapturerAndroid
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.SurfaceTextureHelper
import org.webrtc.VideoSource
import org.webrtc.VideoTrack
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Foreground service implementing genuine full-device Android screen capture via
 * MediaProjection + VirtualDisplay (ScreenCapturerAndroid) + native libwebrtc.
 *
 * Isolation guarantee:
 * - Strictly video-only (0 audio sources, 0 audio tracks, 0 audio transceivers).
 * - Uses its own scoped companion WebSocket ("screen:<ownerUserId>") so the
 *   WebView microphone capture and remote speaker playback remain completely untouched.
 * - Android 14+ (API 34+) compliant: calls startForeground(..., MEDIA_PROJECTION)
 *   BEFORE invoking ScreenCapturerAndroid.startCapture(), and registers a mandatory
 *   MediaProjection.Callback.onStop() listener.
 */
class ScreenShareService : Service() {

    companion object {
        private const val TAG = "DeutschFlowScreenShare"
        private const val CHANNEL_ID = "deutschflow_screen_share"
        private const val NOTIF_ID = 4107

        const val ACTION_START = "com.deutschflow.live.ACTION_START_SCREEN_SHARE"
        const val ACTION_STOP = "com.deutschflow.live.ACTION_STOP_SCREEN_SHARE"

        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
        const val EXTRA_WS_URL = "ws_url"
        const val EXTRA_TOKEN = "token"
        const val EXTRA_ROOM_ID = "room_id"
        const val EXTRA_OWNER_USER_ID = "owner_user_id"
        const val EXTRA_PUBLISHER_PEER_ID = "publisher_peer_id"
        const val EXTRA_TITLE = "title"
        const val EXTRA_ICE_SERVERS_JSON = "ice_servers_json"

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var stateListener: ((state: String, message: String?) -> Unit)? = null

        private fun emitState(state: String, message: String? = null) {
            stateListener?.invoke(state, message)
        }

        private fun ensureEven(v: Int): Int {
            val clamped = max(320, v)
            return if (clamped % 2 == 0) clamped else clamped - 1
        }
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val stopping = AtomicBoolean(false)

    private var okHttpClient: OkHttpClient? = null
    private var webSocket: WebSocket? = null
    private var pingRunnable: Runnable? = null

    private var eglBase: EglBase? = null
    private var peerConnectionFactory: PeerConnectionFactory? = null
    private var surfaceTextureHelper: SurfaceTextureHelper? = null
    private var screenCapturer: ScreenCapturerAndroid? = null
    private var videoSource: VideoSource? = null
    private var videoTrack: VideoTrack? = null
    private var videoStreamId: String = "df_screen_${UUID.randomUUID()}"

    private var wsUrl: String = ""
    private var joinToken: String = ""
    private var ownerUserId: String = ""
    private var publisherPeerId: String = ""
    private var shareTitle: String = "Screen"
    private var clientStartId: Long = 0L
    private var iceServers: List<PeerConnection.IceServer> = emptyList()

    private val peers = ConcurrentHashMap<String, PeerConnection>()
    private val videoSenders = ConcurrentHashMap<String, RtpSender>()
    private val pendingIce = ConcurrentHashMap<String, MutableList<IceCandidate>>()
    private val remoteDescSet = ConcurrentHashMap<String, Boolean>()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent == null) {
            stopSelfCleanly("missing_intent")
            return START_NOT_STICKY
        }

        when (intent.action) {
            ACTION_STOP -> {
                stopSelfCleanly("stopped", "user_stop")
                return START_NOT_STICKY
            }

            ACTION_START -> {
                if (isRunning) {
                    emitState("error", "busy")
                    return START_NOT_STICKY
                }
                val resultCode = intent.getIntExtra(EXTRA_RESULT_CODE, Activity.RESULT_CANCELED)
                val resultData: Intent? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    intent.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    intent.getParcelableExtra(EXTRA_RESULT_DATA)
                }
                wsUrl = intent.getStringExtra(EXTRA_WS_URL).orEmpty()
                joinToken = intent.getStringExtra(EXTRA_TOKEN).orEmpty()
                ownerUserId = intent.getStringExtra(EXTRA_OWNER_USER_ID).orEmpty()
                publisherPeerId = intent.getStringExtra(EXTRA_PUBLISHER_PEER_ID).orEmpty()
                shareTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Screen" }
                clientStartId = System.currentTimeMillis()
                iceServers = parseIceServers(intent.getStringExtra(EXTRA_ICE_SERVERS_JSON).orEmpty())

                if (resultCode != Activity.RESULT_OK || resultData == null || wsUrl.isBlank() || joinToken.isBlank()) {
                    emitState("error", "invalid_start_params")
                    stopSelf()
                    return START_NOT_STICKY
                }

                // Android 14+ requires startForeground with MEDIA_PROJECTION BEFORE getMediaProjection().
                val notification = buildNotification()
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        startForeground(
                            NOTIF_ID,
                            notification,
                            ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
                        )
                    } else {
                        startForeground(NOTIF_ID, notification)
                    }
                } catch (err: Exception) {
                    Log.e(TAG, "Failed to enter foreground mediaProjection service", err)
                    emitState("error", "foreground_service_denied")
                    stopSelf()
                    return START_NOT_STICKY
                }

                stopping.set(false)
                isRunning = true
                emitState("starting")

                val started = initializeCapturePipeline(resultData)
                if (!started) {
                    stopSelfCleanly("error", "capture_init_failed")
                    return START_NOT_STICKY
                }
                connectSignaling()
                return START_NOT_STICKY
            }
        }
        return START_NOT_STICKY
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val capturer = screenCapturer ?: return
        val (w, h) = computeCaptureDimensions()
        try {
            capturer.changeCaptureFormat(w, h, 20)
            Log.i(TAG, "Orientation changed -> adjusted capture format to ${w}x${h}@20fps")
        } catch (err: Exception) {
            Log.w(TAG, "changeCaptureFormat failed", err)
        }
    }

    override fun onDestroy() {
        stopSelfCleanly("stopped", "service_destroyed")
        super.onDestroy()
    }

    private fun computeCaptureDimensions(): Pair<Int, Int> {
        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val dm = DisplayMetrics()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val bounds = wm.currentWindowMetrics.bounds
            dm.widthPixels = bounds.width()
            dm.heightPixels = bounds.height()
        } else {
            @Suppress("DEPRECATION")
            wm.defaultDisplay.getRealMetrics(dm)
        }
        val rawW = max(1, dm.widthPixels)
        val rawH = max(1, dm.heightPixels)
        val maxEdge = 1280.0
        val longEdge = max(rawW, rawH).toDouble()
        val scale = min(1.0, maxEdge / longEdge)
        return Pair(ensureEven((rawW * scale).roundToInt()), ensureEven((rawH * scale).roundToInt()))
    }

    private fun initializeCapturePipeline(resultData: Intent): Boolean {
        return try {
            PeerConnectionFactory.initialize(
                PeerConnectionFactory.InitializationOptions.builder(applicationContext)
                    .setEnableInternalTracer(false)
                    .createInitializationOptions()
            )
            val rootEgl = EglBase.create()
            eglBase = rootEgl

            val encoderFactory = DefaultVideoEncoderFactory(rootEgl.eglBaseContext, true, true)
            val decoderFactory = DefaultVideoDecoderFactory(rootEgl.eglBaseContext)
            val factory = PeerConnectionFactory.builder()
                .setVideoEncoderFactory(encoderFactory)
                .setVideoDecoderFactory(decoderFactory)
                .createPeerConnectionFactory()
            peerConnectionFactory = factory

            val helper = SurfaceTextureHelper.create("DFScreenCaptureThread", rootEgl.eglBaseContext)
            surfaceTextureHelper = helper

            val src = factory.createVideoSource(true)
            videoSource = src

            val capturer = ScreenCapturerAndroid(
                resultData,
                object : MediaProjection.Callback() {
                    override fun onStop() {
                        Log.i(TAG, "MediaProjection stopped by OS or user")
                        mainHandler.post {
                            stopSelfCleanly("stopped", "os_projection_stopped")
                        }
                    }
                }
            )
            screenCapturer = capturer
            capturer.initialize(helper, applicationContext, src.capturerObserver)

            val (w, h) = computeCaptureDimensions()
            capturer.startCapture(w, h, 20)

            val track = factory.createVideoTrack("df_screen_video_${UUID.randomUUID()}", src)
            track.setEnabled(true)
            videoTrack = track
            Log.i(TAG, "Screen capture started: ${w}x${h}@20fps")
            true
        } catch (err: Exception) {
            Log.e(TAG, "Screen capture initialization failed", err)
            false
        }
    }

    private fun connectSignaling() {
        val client = OkHttpClient.Builder()
            .readTimeout(0, TimeUnit.MILLISECONDS)
            .pingInterval(15, TimeUnit.SECONDS)
            .build()
        okHttpClient = client

        val request = Request.Builder().url(wsUrl).build()
        webSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val joinMsg = JSONObject()
                    .put("type", "join")
                    .put("token", joinToken)
                webSocket.send(joinMsg.toString())
                startPingLoop()
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                handleSignalingMessage(text)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                Log.w(TAG, "Signaling WebSocket failure: ${t.message}")
                if (!stopping.get()) {
                    mainHandler.post {
                        stopSelfCleanly("error", "publish-failed")
                    }
                }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (!stopping.get()) {
                    mainHandler.post {
                        stopSelfCleanly("stopped", reason.ifBlank { "ws_closed" })
                    }
                }
            }
        })
    }

    private fun startPingLoop() {
        stopPingLoop()
        val task = object : Runnable {
            override fun run() {
                if (stopping.get()) return
                sendJson(JSONObject().put("type", "ping"))
                mainHandler.postDelayed(this, 8_000L)
            }
        }
        pingRunnable = task
        mainHandler.postDelayed(task, 8_000L)
    }

    private fun stopPingLoop() {
        pingRunnable?.let { mainHandler.removeCallbacks(it) }
        pingRunnable = null
    }

    private fun handleSignalingMessage(raw: String) {
        val msg = try {
            JSONObject(raw)
        } catch (_: Exception) {
            return
        }
        when (msg.optString("type")) {
            "joined" -> {
                val you = msg.optJSONObject("you")
                val myId = you?.optString("userId").orEmpty()
                if (myId.isNotBlank()) publisherPeerId = myId
                val startMsg = JSONObject()
                    .put("type", "screen_share_start")
                    .put("mode", "screen")
                    .put("title", shareTitle.take(90))
                    .put("clientStartId", clientStartId)
                sendJson(startMsg)
                emitState("live")

                val participants = msg.optJSONArray("participants")
                if (participants != null) {
                    syncParticipants(participants)
                }
            }

            "presence" -> {
                val participants = msg.optJSONArray("participants")
                if (participants != null) {
                    syncParticipants(participants)
                }
            }

            "signal" -> {
                val from = msg.optString("from")
                val data = msg.optJSONObject("data") ?: return
                handleSignal(from, data)
            }

            "screen_share_force_stopped", "room_ended" -> {
                mainHandler.post { stopSelfCleanly("stopped", "host_stopped") }
            }

            "screen_share_permission" -> {
                if (!msg.optBoolean("approved", true)) {
                    mainHandler.post { stopSelfCleanly("stopped", "revoked") }
                }
            }

            "screen_share_busy" -> {
                mainHandler.post { stopSelfCleanly("error", "busy") }
            }

            "error" -> {
                val code = msg.optString("code")
                if (code == "OWNER_NOT_IN_ROOM" || code == "VIDEO_PUBLISH_UNAUTHORIZED") {
                    mainHandler.post { stopSelfCleanly("error", code) }
                }
            }
        }
    }

    private fun syncParticipants(participants: JSONArray) {
        val activeIds = HashSet<String>()
        for (i in 0 until participants.length()) {
            val p = participants.optJSONObject(i) ?: continue
            val uid = p.optString("userId")
            if (uid.isBlank() || uid == ownerUserId || uid == publisherPeerId || uid.startsWith("screen:")) {
                continue
            }
            activeIds.add(uid)
            if (!peers.containsKey(uid)) {
                createPeerAndOffer(uid)
            }
        }
        val toRemove = peers.keys.filter { !activeIds.contains(it) }
        for (uid in toRemove) {
            closePeer(uid)
        }
    }

    private fun createPeerAndOffer(peerId: String) {
        val factory = peerConnectionFactory ?: return
        val vTrack = videoTrack ?: return

        val rtcConfig = PeerConnection.RTCConfiguration(iceServers).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
            bundlePolicy = PeerConnection.BundlePolicy.MAXBUNDLE
            rtcpMuxPolicy = PeerConnection.RtcpMuxPolicy.REQUIRE
            continualGatheringPolicy = PeerConnection.ContinualGatheringPolicy.GATHER_CONTINUALLY
        }

        val pc = factory.createPeerConnection(rtcConfig, object : PeerConnection.Observer {
            override fun onIceCandidate(candidate: IceCandidate) {
                val ice = JSONObject()
                    .put("kind", "ice")
                    .put(
                        "candidate",
                        JSONObject()
                            .put("candidate", candidate.sdp)
                            .put("sdpMid", candidate.sdpMid)
                            .put("sdpMLineIndex", candidate.sdpMLineIndex)
                    )
                sendJson(
                    JSONObject()
                        .put("type", "signal")
                        .put("to", peerId)
                        .put("data", ice)
                )
            }

            override fun onIceConnectionChange(state: PeerConnection.IceConnectionState) {
                Log.d(TAG, "Peer $peerId ICE -> $state")
                if (state == PeerConnection.IceConnectionState.FAILED) {
                    peers[peerId]?.restartIce()
                }
            }

            override fun onSignalingChange(state: PeerConnection.SignalingState) {}
            override fun onIceConnectionReceivingChange(receiving: Boolean) {}
            override fun onIceGatheringChange(state: PeerConnection.IceGatheringState) {}
            override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>) {}
            override fun onAddStream(stream: org.webrtc.MediaStream) {}
            override fun onRemoveStream(stream: org.webrtc.MediaStream) {}
            override fun onDataChannel(dc: org.webrtc.DataChannel) {}
            override fun onRenegotiationNeeded() {}
            override fun onAddTrack(receiver: org.webrtc.RtpReceiver, streams: Array<out org.webrtc.MediaStream>) {}
        }) ?: return

        peers[peerId] = pc
        remoteDescSet[peerId] = false

        val sender = pc.addTrack(vTrack, listOf(videoStreamId))
        if (sender != null) {
            videoSenders[peerId] = sender
            tuneVideoSender(sender)
        }

        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "false"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "false"))
        }

        pc.createOffer(object : SdpObserver {
            override fun onCreateSuccess(desc: SessionDescription) {
                pc.setLocalDescription(object : SdpObserver {
                    override fun onSetSuccess() {
                        sendScreenTrackMeta(pc, vTrack)
                        sendJson(
                            JSONObject()
                                .put("type", "signal")
                                .put("to", peerId)
                                .put(
                                    "data",
                                    JSONObject()
                                        .put("kind", "offer")
                                        .put("sdp", desc.description)
                                )
                        )
                    }
                    override fun onSetFailure(error: String?) {
                        Log.w(TAG, "setLocalDescription failed for $peerId: $error")
                    }
                    override fun onCreateSuccess(p0: SessionDescription?) {}
                    override fun onCreateFailure(p0: String?) {}
                }, desc)
            }

            override fun onCreateFailure(error: String?) {
                Log.w(TAG, "createOffer failed for $peerId: $error")
            }

            override fun onSetSuccess() {}
            override fun onSetFailure(p0: String?) {}
        }, constraints)
    }

    private fun tuneVideoSender(sender: RtpSender) {
        try {
            val params = sender.parameters ?: return
            if (params.encodings.isEmpty()) return
            val enc = params.encodings[0]
            enc.maxBitrateBps = 1_500_000
            enc.maxFramerate = 20
            params.degradationPreference = RtpParameters.DegradationPreference.MAINTAIN_RESOLUTION
            sender.parameters = params
        } catch (err: Exception) {
            Log.w(TAG, "Failed to tune video sender parameters", err)
        }
    }

    private fun sendScreenTrackMeta(pc: PeerConnection, track: VideoTrack) {
        val mid = pc.transceivers.firstOrNull { it.sender.track()?.id() == track.id() }?.mid.orEmpty()
        val meta = JSONObject()
            .put("type", "screen_track_meta")
            .put("streamId", videoStreamId)
            .put("trackId", track.id())
        if (mid.isNotBlank()) meta.put("mid", mid)
        sendJson(meta)
    }

    private fun handleSignal(from: String, data: JSONObject) {
        val pc = peers[from] ?: return
        when (data.optString("kind")) {
            "answer" -> {
                val sdp = data.optString("sdp")
                if (sdp.isBlank()) return
                val remoteDesc = SessionDescription(SessionDescription.Type.ANSWER, sdp)
                pc.setRemoteDescription(object : SdpObserver {
                    override fun onSetSuccess() {
                        remoteDescSet[from] = true
                        val queued = pendingIce.remove(from) ?: return
                        for (cand in queued) {
                            pc.addIceCandidate(cand)
                        }
                    }

                    override fun onSetFailure(error: String?) {
                        Log.w(TAG, "setRemoteDescription answer failed for $from: $error")
                    }

                    override fun onCreateSuccess(p0: SessionDescription?) {}
                    override fun onCreateFailure(p0: String?) {}
                }, remoteDesc)
            }

            "ice" -> {
                val candObj = data.optJSONObject("candidate") ?: return
                val candStr = candObj.optString("candidate")
                val sdpMid = candObj.optString("sdpMid")
                val mLineIdx = candObj.optInt("sdpMLineIndex", 0)
                if (candStr.isBlank()) return
                val candidate = IceCandidate(sdpMid, mLineIdx, candStr)
                if (remoteDescSet[from] == true) {
                    pc.addIceCandidate(candidate)
                } else {
                    pendingIce.getOrPut(from) { mutableListOf() }.add(candidate)
                }
            }
        }
    }

    private fun closePeer(peerId: String) {
        pendingIce.remove(peerId)
        remoteDescSet.remove(peerId)
        videoSenders.remove(peerId)
        val pc = peers.remove(peerId) ?: return
        try {
            pc.close()
            pc.dispose()
        } catch (_: Exception) {
        }
    }

    private fun sendJson(obj: JSONObject) {
        try {
            webSocket?.send(obj.toString())
        } catch (_: Exception) {
        }
    }

    private fun parseIceServers(json: String): List<PeerConnection.IceServer> {
        val out = mutableListOf<PeerConnection.IceServer>()
        try {
            val arr = JSONArray(json)
            for (i in 0 until arr.length()) {
                val item = arr.optJSONObject(i) ?: continue
                val urlsVal = item.opt("urls") ?: continue
                val urlList = mutableListOf<String>()
                when (urlsVal) {
                    is String -> urlList.add(urlsVal)
                    is JSONArray -> {
                        for (j in 0 until urlsVal.length()) {
                            val u = urlsVal.optString(j)
                            if (u.isNotBlank()) urlList.add(u)
                        }
                    }
                }
                if (urlList.isEmpty()) continue
                val builder = PeerConnection.IceServer.builder(urlList)
                val user = item.optString("username")
                val cred = item.optString("credential")
                if (user.isNotBlank()) builder.setUsername(user)
                if (cred.isNotBlank()) builder.setPassword(cred)
                out.add(builder.createIceServer())
            }
        } catch (_: Exception) {
        }
        if (out.isEmpty()) {
            out.add(PeerConnection.IceServer.builder("stun:stun.cloudflare.com:3478").createIceServer())
            out.add(PeerConnection.IceServer.builder("stun:stun.l.google.com:19302").createIceServer())
        }
        return out
    }

    private fun stopSelfCleanly(finalState: String, reason: String? = null) {
        if (!stopping.compareAndSet(false, true)) return
        isRunning = false
        stopPingLoop()

        try {
            webSocket?.send(
                JSONObject()
                    .put("type", "screen_share_stop")
                    .put("clientStartId", clientStartId)
                    .toString()
            )
        } catch (_: Exception) {
        }
        try {
            webSocket?.close(1000, "stopped")
        } catch (_: Exception) {
        }
        webSocket = null

        for (uid in peers.keys.toList()) {
            closePeer(uid)
        }

        try {
            screenCapturer?.stopCapture()
        } catch (_: Exception) {
        }
        try {
            screenCapturer?.dispose()
        } catch (_: Exception) {
        }
        screenCapturer = null

        try {
            videoTrack?.setEnabled(false)
            videoTrack?.dispose()
        } catch (_: Exception) {
        }
        videoTrack = null

        try {
            videoSource?.dispose()
        } catch (_: Exception) {
        }
        videoSource = null

        try {
            surfaceTextureHelper?.dispose()
        } catch (_: Exception) {
        }
        surfaceTextureHelper = null

        try {
            peerConnectionFactory?.dispose()
        } catch (_: Exception) {
        }
        peerConnectionFactory = null

        try {
            eglBase?.release()
        } catch (_: Exception) {
        }
        eglBase = null

        okHttpClient?.dispatcher?.executorService?.shutdown()
        okHttpClient = null

        emitState(finalState, reason)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.screen_share_channel_name),
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = getString(R.string.screen_share_channel_desc)
            setShowBadge(false)
        }
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val stopIntent = Intent(this, ScreenShareService::class.java).apply {
            action = ACTION_STOP
        }
        val stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_screen_share)
            .setContentTitle(getString(R.string.screen_share_notif_title))
            .setContentText(getString(R.string.screen_share_notif_text))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setContentIntent(openPending)
            .addAction(0, getString(R.string.screen_share_stop_action), stopPending)
            .build()
    }
}
