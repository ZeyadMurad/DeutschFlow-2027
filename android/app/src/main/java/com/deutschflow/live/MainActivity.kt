package com.deutschflow.live

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * MainActivity hosting the live DeutschFlow WebView with:
 * - Strict HTTPS host enforcement (deutschflow-304k.onrender.com).
 * - Full WebRTC mic/camera runtime permission forwarding (audio engine preserved).
 * - File chooser support for PDF / PPTX / DOCX / Image / Video presentation uploads.
 * - Native window.Capacitor.Plugins.DeutschFlowScreenShare bridge wired to
 *   MediaProjectionManager system consent + ScreenShareService foreground capture.
 */
class MainActivity : AppCompatActivity() {

    companion object {
        private const val ALLOWED_HOST = "deutschflow-304k.onrender.com"
        private const val APP_URL = "https://$ALLOWED_HOST/"
    }

    private lateinit var webView: WebView
    private var fileChooserCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null

    private var pendingStartCallId: String? = null
    private var pendingStartParams: JSONObject? = null

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = fileChooserCallback
        fileChooserCallback = null
        if (callback == null) return@registerForActivityResult
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }
        val data = result.data!!
        val uris = mutableListOf<Uri>()
        val clip = data.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i)?.uri?.let { uris.add(it) }
            }
        } else {
            data.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    private val runtimePermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ ->
        val req = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (req == null) return@registerForActivityResult
        val grants = mutableListOf<String>()
        for (res in req.resources) {
            if (res == PermissionRequest.RESOURCE_AUDIO_CAPTURE &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            ) {
                grants.add(res)
            }
            if (res == PermissionRequest.RESOURCE_VIDEO_CAPTURE &&
                ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
            ) {
                grants.add(res)
            }
        }
        if (grants.isNotEmpty()) {
            req.grant(grants.toTypedArray())
        } else {
            req.deny()
        }
    }

    private val mediaProjectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callId = pendingStartCallId
        val params = pendingStartParams
        pendingStartCallId = null
        pendingStartParams = null

        if (callId == null || params == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            resolveJsCall(callId, JSONObject().put("ok", false).put("reason", "cancelled"))
            emitJsState("cancelled", "user_cancelled")
            return@registerForActivityResult
        }

        val serviceIntent = Intent(this, ScreenShareService::class.java).apply {
            action = ScreenShareService.ACTION_START
            putExtra(ScreenShareService.EXTRA_RESULT_CODE, result.resultCode)
            putExtra(ScreenShareService.EXTRA_RESULT_DATA, result.data)
            putExtra(ScreenShareService.EXTRA_WS_URL, params.optString("wsUrl"))
            putExtra(ScreenShareService.EXTRA_TOKEN, params.optString("token"))
            putExtra(ScreenShareService.EXTRA_ROOM_ID, params.optString("roomId"))
            putExtra(ScreenShareService.EXTRA_OWNER_USER_ID, params.optString("ownerUserId"))
            putExtra(ScreenShareService.EXTRA_PUBLISHER_PEER_ID, params.optString("publisherPeerId"))
            putExtra(ScreenShareService.EXTRA_TITLE, params.optString("title", "Screen"))
            putExtra(
                ScreenShareService.EXTRA_ICE_SERVERS_JSON,
                params.optJSONArray("iceServers")?.toString() ?: "[]"
            )
        }

        try {
            ContextCompat.startForegroundService(this, serviceIntent)
            resolveJsCall(callId, JSONObject().put("ok", true))
        } catch (err: Exception) {
            resolveJsCall(
                callId,
                JSONObject()
                    .put("ok", false)
                    .put("reason", "capture-failed")
                    .put("message", err.message ?: "start_service_failed")
            )
            emitJsState("error", "start_service_failed")
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Request POST_NOTIFICATIONS early on Android 13+ so the foreground stop control is visible.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            runtimePermissionsLauncher.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
        }

        ScreenShareService.stateListener = { state, message ->
            runOnUiThread { emitJsState(state, message) }
        }

        webView = WebView(this)
        setContentView(webView)

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString DeutschFlowAndroidApp/1.0"
        }

        webView.addJavascriptInterface(DeutschFlowScreenShareBridge(), "DeutschFlowAndroidBridge")

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.scheme == "https" && uri.host == ALLOWED_HOST) {
                    return false
                }
                // External links open safely in the system browser
                startActivity(Intent(Intent.ACTION_VIEW, uri))
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                val host = Uri.parse(url).host
                if (host == ALLOWED_HOST) {
                    injectCapacitorCompatibleBridge(view)
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    if (request.origin?.host != ALLOWED_HOST) {
                        request.deny()
                        return@runOnUiThread
                    }
                    val neededAndroidPerms = mutableListOf<String>()
                    val immediateGrants = mutableListOf<String>()
                    for (res in request.resources) {
                        when (res) {
                            PermissionRequest.RESOURCE_AUDIO_CAPTURE -> {
                                if (ContextCompat.checkSelfPermission(
                                        this@MainActivity,
                                        Manifest.permission.RECORD_AUDIO
                                    ) == PackageManager.PERMISSION_GRANTED
                                ) {
                                    immediateGrants.add(res)
                                } else {
                                    neededAndroidPerms.add(Manifest.permission.RECORD_AUDIO)
                                }
                            }

                            PermissionRequest.RESOURCE_VIDEO_CAPTURE -> {
                                if (ContextCompat.checkSelfPermission(
                                        this@MainActivity,
                                        Manifest.permission.CAMERA
                                    ) == PackageManager.PERMISSION_GRANTED
                                ) {
                                    immediateGrants.add(res)
                                } else {
                                    neededAndroidPerms.add(Manifest.permission.CAMERA)
                                }
                            }
                        }
                    }
                    if (neededAndroidPerms.isNotEmpty()) {
                        pendingWebPermissionRequest = request
                        runtimePermissionsLauncher.launch(neededAndroidPerms.toTypedArray())
                    } else if (immediateGrants.isNotEmpty()) {
                        request.grant(immediateGrants.toTypedArray())
                    } else {
                        request.deny()
                    }
                }
            }

            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                fileChooserCallback?.onReceiveValue(null)
                fileChooserCallback = callback
                return try {
                    val intent = params.createIntent()
                    filePickerLauncher.launch(intent)
                    true
                } catch (_: Exception) {
                    fileChooserCallback = null
                    false
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) webView.goBack() else finish()
            }
        })

        webView.loadUrl(resolveLaunchUrl(intent) ?: APP_URL)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val target = resolveLaunchUrl(intent, onlyIfDeepLink = true) ?: return
        val uri = Uri.parse(target)
        if (uri.scheme == "https" && uri.host == ALLOWED_HOST) {
            webView.loadUrl(target)
        }
    }

    /**
     * Parses a verified DeutschFlow deep link (deutschflow://live/room?roomId=...&share=request
     * or https://deutschflow-304k.onrender.com/live/room?roomId=...) into a safe HTTPS URL.
     * NEVER accepts or forwards tokens, secrets, or arbitrary hosts/URLs.
     */
    private fun resolveLaunchUrl(launchIntent: Intent?, onlyIfDeepLink: Boolean = false): String? {
        val data = launchIntent?.data
        if (data == null || launchIntent.action != Intent.ACTION_VIEW) {
            return if (onlyIfDeepLink) null else APP_URL
        }
        val isCustom = data.scheme == "deutschflow" && data.host == "live" && (data.path?.startsWith("/room") == true)
        val isHttps = data.scheme == "https" && data.host == ALLOWED_HOST && (data.path?.startsWith("/live/room") == true)
        if (!isCustom && !isHttps) {
            return if (onlyIfDeepLink) null else APP_URL
        }
        val rawRoomId = data.getQueryParameter("roomId")?.trim().orEmpty()
        val safeRoomId = if (Regex("^[a-zA-Z0-9_-]{1,80}$").matches(rawRoomId)) rawRoomId else ""
        val requestShare = data.getQueryParameter("share") == "request"
        if (safeRoomId.isEmpty() && !requestShare) {
            return APP_URL
        }
        val builder = Uri.parse(APP_URL).buildUpon()
        if (safeRoomId.isNotEmpty()) builder.appendQueryParameter("df_room", safeRoomId)
        if (requestShare) builder.appendQueryParameter("df_native_share", "1")
        return builder.build().toString()
    }

    override fun onDestroy() {
        ScreenShareService.stateListener = null
        super.onDestroy()
    }

    private fun injectCapacitorCompatibleBridge(view: WebView) {
        val js = """
            (function () {
              if (window.__dfNativeBridgeInstalled) return;
              window.__dfNativeBridgeInstalled = true;
              var pending = {};
              var listeners = [];
              var seq = 1;
              window.__dfResolveNative = function (callId, jsonStr) {
                var p = pending[callId];
                if (!p) return;
                delete pending[callId];
                try { p.resolve(JSON.parse(jsonStr)); } catch (e) { p.resolve({ ok: false, reason: 'capture-failed' }); }
              };
              window.__dfEmitNativeState = function (jsonStr) {
                var ev;
                try { ev = JSON.parse(jsonStr); } catch (e) { return; }
                for (var i = 0; i < listeners.length; i++) {
                  try { listeners[i](ev); } catch (e) {}
                }
              };
              function callNative(method, payload) {
                return new Promise(function (resolve) {
                  var id = 'c_' + (seq++);
                  pending[id] = { resolve: resolve };
                  window.DeutschFlowAndroidBridge.invoke(method, id, JSON.stringify(payload || {}));
                });
              }
              window.Capacitor = {
                isNativePlatform: function () { return true; },
                getPlatform: function () { return 'android'; },
                Plugins: {
                  DeutschFlowScreenShare: {
                    getCapabilities: function () { return callNative('getCapabilities', {}); },
                    startBroadcast: function (params) { return callNative('startBroadcast', params); },
                    stopBroadcast: function () { return callNative('stopBroadcast', {}); },
                    addListener: function (eventName, cb) {
                      if (eventName === 'stateChange' && typeof cb === 'function') {
                        listeners.push(cb);
                      }
                      return Promise.resolve({
                        remove: function () {
                          var idx = listeners.indexOf(cb);
                          if (idx >= 0) listeners.splice(idx, 1);
                          return Promise.resolve();
                        }
                      });
                    }
                  }
                }
              };
            })();
        """.trimIndent()
        view.evaluateJavascript(js, null)
    }

    private fun resolveJsCall(callId: String, payload: JSONObject) {
        val safeCall = JSONObject.quote(callId)
        val safeJson = JSONObject.quote(payload.toString())
        runOnUiThread {
            webView.evaluateJavascript("window.__dfResolveNative && window.__dfResolveNative($safeCall, $safeJson);", null)
        }
    }

    private fun emitJsState(state: String, message: String? = null) {
        val ev = JSONObject().put("state", state)
        if (!message.isNullOrBlank()) ev.put("message", message)
        val safeJson = JSONObject.quote(ev.toString())
        webView.evaluateJavascript("window.__dfEmitNativeState && window.__dfEmitNativeState($safeJson);", null)
    }

    private inner class DeutschFlowScreenShareBridge {
        @JavascriptInterface
        fun invoke(method: String, callId: String, payloadJson: String) {
            runOnUiThread {
                val currentHost = Uri.parse(webView.url ?: "").host
                if (currentHost != ALLOWED_HOST) {
                    resolveJsCall(callId, JSONObject().put("ok", false).put("reason", "unauthorized"))
                    return@runOnUiThread
                }
                when (method) {
                    "getCapabilities" -> {
                        val caps = JSONObject()
                            .put("available", true)
                            .put("platform", "android-native")
                            .put("supportsBackgroundApps", true)
                            .put("supportsSystemAudio", false)
                        resolveJsCall(callId, caps)
                    }

                    "startBroadcast" -> {
                        if (ScreenShareService.isRunning) {
                            resolveJsCall(callId, JSONObject().put("ok", false).put("reason", "busy"))
                            return@runOnUiThread
                        }
                        val params = try {
                            JSONObject(payloadJson)
                        } catch (_: Exception) {
                            resolveJsCall(callId, JSONObject().put("ok", false).put("reason", "capture-failed"))
                            return@runOnUiThread
                        }
                        val wsUrl = params.optString("wsUrl")
                        if (!wsUrl.startsWith("wss://$ALLOWED_HOST/")) {
                            resolveJsCall(callId, JSONObject().put("ok", false).put("reason", "unauthorized"))
                            return@runOnUiThread
                        }
                        pendingStartCallId = callId
                        pendingStartParams = params
                        emitJsState("requesting_consent")
                        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                        mediaProjectionLauncher.launch(mpm.createScreenCaptureIntent())
                    }

                    "stopBroadcast" -> {
                        if (ScreenShareService.isRunning) {
                            val stopIntent = Intent(this@MainActivity, ScreenShareService::class.java).apply {
                                action = ScreenShareService.ACTION_STOP
                            }
                            startService(stopIntent)
                        }
                        resolveJsCall(callId, JSONObject().put("ok", true))
                    }

                    else -> {
                        resolveJsCall(callId, JSONObject().put("ok", false).put("reason", "unsupported"))
                    }
                }
            }
        }
    }
}
