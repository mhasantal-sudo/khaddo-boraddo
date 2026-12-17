export interface AndroidAppConfig {
  appName: string;
  shortName: string;
  packageName: string;
  versionName: string;
  versionCode: number;
  targetUrl: string;
  primaryColor: string;
  secondaryColor: string;
  orientation: 'unspecified' | 'portrait' | 'landscape';
  enableCameraQr: boolean;
  enableFileUpload: boolean;
  enablePdfDownloads: boolean;
  enablePullToRefresh: boolean;
  enableDeepLinks: boolean;
  openExternalVerifyInBrowser: boolean;
  hideAppsScriptBanner: boolean;
  bundleOfflineAssets?: boolean;
}

export const DEFAULT_TARGET_URL = 'https://appassets.androidplatform.net/index.html';

export const DEFAULT_ANDROID_CONFIG: AndroidAppConfig = {
  appName: 'খাদ্যশস্য বরাদ্দ ও বিতরণ',
  shortName: 'খাদ্যবরাদ্দ',
  packageName: 'com.foodalloc.upazila',
  versionName: '1.0.3',
  versionCode: 3,
  targetUrl: DEFAULT_TARGET_URL,
  primaryColor: '#0d6e4e',
  secondaryColor: '#065f46',
  orientation: 'portrait',
  enableCameraQr: true,
  enableFileUpload: true,
  enablePdfDownloads: true,
  enablePullToRefresh: false,
  enableDeepLinks: false,
  openExternalVerifyInBrowser: true,
  hideAppsScriptBanner: false,
  bundleOfflineAssets: true,
};

export function validateAndroidConfig(config: AndroidAppConfig): string[] {
  const errors: string[] = [];
  if (!config.appName.trim()) {
    errors.push('App name cannot be empty.');
  }
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}$/.test(config.packageName)) {
    errors.push('Package name must be valid reverse-DNS format (e.g. com.foodalloc.upazila).');
  }
  if (!/^#[0-9a-fA-F]{6}$/.test(config.primaryColor)) {
    errors.push('Primary color must be a 6-digit hex color.');
  }
  if (!Number.isInteger(config.versionCode) || config.versionCode < 1) {
    errors.push('Version code must be a positive integer.');
  }
  return errors;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

function escapeKotlinString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function generateAndroidManifestXml(config: AndroidAppConfig): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="28" />

    <uses-feature android:name="android.hardware.camera" android:required="false" />
    <uses-feature android:name="android.hardware.camera.autofocus" android:required="false" />

    <queries>
        <intent>
            <action android:name="android.media.action.IMAGE_CAPTURE" />
        </intent>
        <intent>
            <action android:name="android.intent.action.GET_CONTENT" />
            <data android:mimeType="*/*" />
        </intent>
        <intent>
            <action android:name="android.intent.action.OPEN_DOCUMENT" />
            <data android:mimeType="*/*" />
        </intent>
    </queries>

    <application
        android:allowBackup="true"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher_round"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.KhaddoStock"
        android:usesCleartextTraffic="false">

        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="${config.packageName}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:screenOrientation="${config.orientation}"
            android:configChanges="orientation|screenSize|screenLayout|keyboard|keyboardHidden|smallestScreenSize|uiMode|density">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data
                    android:scheme="khaddostock"
                    android:host="auth-callback" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`;
}

export function generateAppBuildGradleKts(config: AndroidAppConfig): string {
  return `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "${config.packageName}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${config.packageName}"
        minSdk = 24
        targetSdk = 35
        versionCode = ${config.versionCode}
        versionName = "${escapeKotlinString(config.versionName)}"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.webkit:webkit:1.12.1")
}
`;
}

export function generateRootBuildGradleKts(): string {
  return `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
`;
}

export function generateSettingsGradleKts(config: AndroidAppConfig): string {
  const safeRootName = config.shortName.replace(/[^a-zA-Z0-9_-]/g, '') || 'KhaddoBoraddo';
  return `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "${safeRootName}"
include(":app")
`;
}

export function generateGradleProperties(): string {
  return `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`;
}

export function generateGradleWrapperProperties(): string {
  return `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip
networkTimeout=10000
validateDistributionUrl=true
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`;
}

export function generateStringsXml(config: AndroidAppConfig): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${escapeXml(config.appName)}</string>
    <string name="offline_title">অ্যাপ লোড করা যায়নি</string>
    <string name="offline_message">পুনরায় লোড করতে নিচের বাটনে চাপ দিন।</string>
    <string name="retry_button">আবার চেষ্টা করুন</string>
</resources>
`;
}

export function generateColorsXml(config: AndroidAppConfig): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="brand_primary">${config.primaryColor}</color>
    <color name="brand_secondary">${config.secondaryColor}</color>
    <color name="ic_launcher_background">${config.primaryColor}</color>
    <color name="surface_bg">#F5F7F6</color>
    <color name="ink_primary">#0F172A</color>
</resources>
`;
}

export function generateThemesXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.KhaddoStock" parent="Theme.Material3.Light.NoActionBar">
        <item name="colorPrimary">@color/brand_primary</item>
        <item name="colorSecondary">@color/brand_secondary</item>
        <item name="android:statusBarColor">@color/brand_primary</item>
        <item name="android:navigationBarColor">@color/surface_bg</item>
    </style>
</resources>
`;
}

export function generateFilePathsXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="captures" path="captures/" />
    <cache-path name="exports" path="." />
    <files-path name="files" path="." />
    <external-files-path name="external_files" path="." />
    <external-cache-path name="external_cache" path="." />
</paths>
`;
}

export function generateActivityMainXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:id="@+id/rootContainer"
    android:layout_width="match_parent"
    android:layout_height="match_parent"
    android:background="@color/surface_bg"
    android:fitsSystemWindows="true">

    <androidx.swiperefreshlayout.widget.SwipeRefreshLayout
        android:id="@+id/swipeRefresh"
        android:layout_width="match_parent"
        android:layout_height="match_parent">

        <WebView
            android:id="@+id/webView"
            android:layout_width="match_parent"
            android:layout_height="match_parent" />
    </androidx.swiperefreshlayout.widget.SwipeRefreshLayout>

    <ProgressBar
        android:id="@+id/progressBar"
        style="?android:attr/progressBarStyleHorizontal"
        android:layout_width="match_parent"
        android:layout_height="3dp"
        android:layout_gravity="top"
        android:max="100"
        android:progressTint="@color/brand_primary"
        android:visibility="gone" />

    <LinearLayout
        android:id="@+id/offlineView"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        android:background="@color/surface_bg"
        android:gravity="center"
        android:orientation="vertical"
        android:padding="28dp"
        android:visibility="gone">

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:text="@string/offline_title"
            android:textColor="@color/ink_primary"
            android:textSize="20sp"
            android:textStyle="bold" />

        <TextView
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="8dp"
            android:gravity="center"
            android:text="@string/offline_message"
            android:textColor="#475569"
            android:textSize="14sp" />

        <com.google.android.material.button.MaterialButton
            android:id="@+id/retryButton"
            android:layout_width="wrap_content"
            android:layout_height="wrap_content"
            android:layout_marginTop="20dp"
            android:backgroundTint="@color/brand_primary"
            android:text="@string/retry_button" />
    </LinearLayout>
</FrameLayout>
`;
}

export function generateAdaptiveIconXml(): string {
  return `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`;
}

export function generateAdaptiveForegroundXml(_config: AndroidAppConfig): string {
  const grainPath = 'M0,-25 C14,-11 14,11 0,25 C-14,11 -14,-11 0,-25 Z';
  const sideGrainPath = 'M0,-21 C12,-9 12,9 0,21 C-12,9 -12,-9 0,-21 Z';
  return `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:translateX="21"
        android:translateY="21"
        android:scaleX="0.1289"
        android:scaleY="0.1289">
        <path
            android:strokeColor="#FCD34D"
            android:strokeWidth="8"
            android:strokeLineCap="round"
            android:pathData="M250,398 Q186,290 162,178" />
        <path
            android:strokeColor="#FCD34D"
            android:strokeWidth="8"
            android:strokeLineCap="round"
            android:pathData="M262,398 Q326,290 350,178" />

        <group android:translateX="154" android:translateY="156" android:rotation="-22">
            <path android:fillColor="#FDE047" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="140" android:translateY="198" android:rotation="-50">
            <path android:fillColor="#FACC15" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="178" android:translateY="186" android:rotation="12">
            <path android:fillColor="#FACC15" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="150" android:translateY="244" android:rotation="-50">
            <path android:fillColor="#FBBF24" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="190" android:translateY="232" android:rotation="12">
            <path android:fillColor="#FBBF24" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="166" android:translateY="290" android:rotation="-48">
            <path android:fillColor="#F59E0B" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="206" android:translateY="278" android:rotation="14">
            <path android:fillColor="#F59E0B" android:pathData="${sideGrainPath}" />
        </group>

        <group android:translateX="358" android:translateY="156" android:rotation="22">
            <path android:fillColor="#FDE047" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="372" android:translateY="198" android:rotation="50">
            <path android:fillColor="#FACC15" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="334" android:translateY="186" android:rotation="-12">
            <path android:fillColor="#FACC15" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="362" android:translateY="244" android:rotation="50">
            <path android:fillColor="#FBBF24" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="322" android:translateY="232" android:rotation="-12">
            <path android:fillColor="#FBBF24" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="346" android:translateY="290" android:rotation="48">
            <path android:fillColor="#F59E0B" android:pathData="${sideGrainPath}" />
        </group>
        <group android:translateX="306" android:translateY="278" android:rotation="-14">
            <path android:fillColor="#F59E0B" android:pathData="${sideGrainPath}" />
        </group>

        <path
            android:strokeColor="#FEF08A"
            android:strokeWidth="10"
            android:strokeLineCap="round"
            android:pathData="M256,416 L256,146" />
        <group android:translateX="256" android:translateY="112">
            <path android:fillColor="#FEF08A" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="230" android:translateY="156" android:rotation="-36">
            <path android:fillColor="#FDE047" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="282" android:translateY="156" android:rotation="36">
            <path android:fillColor="#FDE047" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="226" android:translateY="204" android:rotation="-38">
            <path android:fillColor="#FACC15" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="286" android:translateY="204" android:rotation="38">
            <path android:fillColor="#FACC15" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="226" android:translateY="254" android:rotation="-38">
            <path android:fillColor="#FBBF24" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="286" android:translateY="254" android:rotation="38">
            <path android:fillColor="#FBBF24" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="229" android:translateY="304" android:rotation="-36">
            <path android:fillColor="#F59E0B" android:pathData="${grainPath}" />
        </group>
        <group android:translateX="283" android:translateY="304" android:rotation="36">
            <path android:fillColor="#F59E0B" android:pathData="${grainPath}" />
        </group>

        <path
            android:fillColor="#FFFFFF"
            android:pathData="M254,410 C190,405 134,358 120,288 C166,318 212,356 254,398 Z" />
        <path
            android:fillColor="#FFFFFF"
            android:pathData="M258,410 C322,405 378,358 392,288 C346,318 300,356 258,398 Z" />
        <path
            android:fillColor="#FFFFFF"
            android:pathData="M242,384 H270 A8,8 0 0,1 278,392 A8,8 0 0,1 270,400 H242 A8,8 0 0,1 234,392 A8,8 0 0,1 242,384 Z" />
    </group>
</vector>
`;
}

export function generateMainActivityKt(config: AndroidAppConfig): string {
  const candidateUrl = (config.targetUrl || '').trim();
  const isPreviewHost =
    !candidateUrl ||
    /aistudio\.google\.com|ais-dev-|ais-pre-|\.run\.app/i.test(candidateUrl);
  const startUrl =
    config.bundleOfflineAssets !== false || isPreviewHost
      ? DEFAULT_TARGET_URL
      : escapeKotlinString(candidateUrl);

  return `package ${config.packageName}

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.util.Base64
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.WebViewAssetLoader
import com.google.android.material.button.MaterialButton
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.ArrayList
import java.util.concurrent.ConcurrentHashMap

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var swipeRefresh: SwipeRefreshLayout
    private lateinit var progressBar: ProgressBar
    private lateinit var offlineView: LinearLayout
    private lateinit var retryButton: MaterialButton
    private lateinit var assetLoader: WebViewAssetLoader

    private val initialUrl = "${startUrl}"
    private var fileUploadCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCameraUri: Uri? = null
    private var pendingCaptureMode = false
    private var pendingCaptureAllowMultiple = false
    private var pendingCaptureMimeTypes: List<String> = emptyList()
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private var pendingAuthCallbackJson: String? = null
    private var isPageLoaded = false

    companion object {
        private const val KEY_PENDING_CAMERA_URI = "pending_camera_uri"
        private val nativeCookieJar = ConcurrentHashMap<String, ConcurrentHashMap<String, String>>()
        private val offlineStoreLock = Any()
    }

    private fun hasUriData(uri: Uri?): Boolean {
        if (uri == null) return false
        try {
            val afdHasBytes = contentResolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
                afd.length > 0 || afd.parcelFileDescriptor.statSize > 0
            } ?: false
            if (afdHasBytes) return true
        } catch (_: Exception) {
        }
        return try {
            contentResolver.openInputStream(uri)?.use { stream ->
                stream.read() != -1
            } ?: false
        } catch (_: Exception) {
            false
        }
    }

    private fun createCameraPhotoUri(): Uri? {
        return try {
            val captureDir = File(cacheDir, "captures")
            if (!captureDir.exists()) captureDir.mkdirs()
            val photoFile = File(captureDir, "cam_" + System.currentTimeMillis() + ".jpg")
            FileProvider.getUriForFile(
                this,
                "${config.packageName}.fileprovider",
                photoFile
            )
        } catch (_: Exception) {
            null
        }
    }

    private fun deliverSelectedUris(uris: Array<Uri>?) {
        val callback = fileUploadCallback
        fileUploadCallback = null
        callback?.onReceiveValue(uris)
    }

    private fun launchCameraCapture() {
        val uri = createCameraPhotoUri()
        if (uri == null) {
            Toast.makeText(this, "ক্যামেরা ফাইল তৈরি করা যায়নি।", Toast.LENGTH_SHORT).show()
            deliverSelectedUris(null)
            return
        }
        pendingCameraUri = uri
        try {
            takePictureLauncher.launch(uri)
        } catch (_: Exception) {
            pendingCameraUri = null
            Toast.makeText(this, "ডিভাইসে ক্যামেরা অ্যাপ পাওয়া যায়নি।", Toast.LENGTH_SHORT).show()
            deliverSelectedUris(null)
        }
    }

    private fun launchFileOrCombinedChooser(
        allowMultiple: Boolean,
        acceptedTypes: List<String>,
        includeCameraShortcut: Boolean
    ) {
        val normalizedMimes = acceptedTypes
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
            .flatMap { token ->
                when {
                    token == ".pdf" -> listOf("application/pdf")
                    token == ".jpg" || token == ".jpeg" -> listOf("image/jpeg")
                    token == ".png" -> listOf("image/png")
                    token == ".webp" -> listOf("image/webp")
                    token == ".json" -> listOf("application/json", "text/plain")
                    token.contains("/") -> listOf(token)
                    else -> emptyList()
                }
            }
            .distinct()

        val wantsImageOrAny = normalizedMimes.isEmpty() ||
            normalizedMimes.any { it.startsWith("image/") || it == "*/*" }

        val contentIntent = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = if (normalizedMimes.size == 1) normalizedMimes[0] else "*/*"
            if (normalizedMimes.size > 1) {
                putExtra(Intent.EXTRA_MIME_TYPES, normalizedMimes.toTypedArray())
            }
            if (allowMultiple) {
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            }
        }

        val extraIntents = ArrayList<Intent>()
        if (includeCameraShortcut && wantsImageOrAny) {
            val hasCameraPerm = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.CAMERA
            ) == PackageManager.PERMISSION_GRANTED
            if (hasCameraPerm) {
                val camUri = createCameraPhotoUri()
                if (camUri != null) {
                    pendingCameraUri = camUri
                    val camIntent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
                        putExtra(MediaStore.EXTRA_OUTPUT, camUri)
                        addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    extraIntents.add(camIntent)
                }
            }
        }

        val chooser = Intent.createChooser(contentIntent, "ছবি, PDF বা ফাইল বাছাই করুন").apply {
            if (extraIntents.isNotEmpty()) {
                putExtra(Intent.EXTRA_INITIAL_INTENTS, extraIntents.toTypedArray())
            }
        }
        try {
            fileChooserLauncher.launch(chooser)
        } catch (_: Exception) {
            pendingCameraUri = null
            deliverSelectedUris(null)
        }
    }

    private val takePictureLauncher =
        registerForActivityResult(ActivityResultContracts.TakePicture()) { success ->
            val camUri = pendingCameraUri
            pendingCameraUri = null
            if (success && camUri != null && hasUriData(camUri)) {
                deliverSelectedUris(arrayOf(camUri))
            } else {
                deliverSelectedUris(null)
            }
        }

    private val cameraPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (pendingCaptureMode) {
                pendingCaptureMode = false
                if (granted) {
                    launchCameraCapture()
                } else {
                    Toast.makeText(
                        this,
                        "ক্যামেরা ব্যবহারের অনুমতি না থাকায় ফাইল থেকে ছবি বাছাই করুন।",
                        Toast.LENGTH_LONG
                    ).show()
                    launchFileOrCombinedChooser(pendingCaptureAllowMultiple, pendingCaptureMimeTypes, false)
                }
            }
        }

    private val webPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
            val req = pendingWebPermissionRequest
            pendingWebPermissionRequest = null
            if (req != null) {
                try {
                    req.grant(req.resources)
                } catch (_: Exception) {
                }
            }
        }

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val camUri = pendingCameraUri
            pendingCameraUri = null
            if (result.resultCode != Activity.RESULT_OK) {
                deliverSelectedUris(null)
                return@registerForActivityResult
            }
            val uris = ArrayList<Uri>()
            val clipData = result.data?.clipData
            if (clipData != null && clipData.itemCount > 0) {
                for (i in 0 until clipData.itemCount) {
                    clipData.getItemAt(i)?.uri?.let { uris.add(it) }
                }
            } else {
                result.data?.data?.let { uris.add(it) }
            }
            if (uris.isEmpty() && camUri != null && hasUriData(camUri)) {
                uris.add(camUri)
            }
            deliverSelectedUris(if (uris.isNotEmpty()) uris.toTypedArray() else null)
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val rootContainer = findViewById<FrameLayout>(R.id.rootContainer)
        val insetsController = WindowInsetsControllerCompat(window, window.decorView)
        insetsController.isAppearanceLightStatusBars = true
        insetsController.isAppearanceLightNavigationBars = true

        ViewCompat.setOnApplyWindowInsetsListener(rootContainer) { view, windowInsets ->
            val bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            WindowInsetsCompat.CONSUMED
        }

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        webView = findViewById(R.id.webView)
        swipeRefresh = findViewById(R.id.swipeRefresh)
        progressBar = findViewById(R.id.progressBar)
        offlineView = findViewById(R.id.offlineView)
        retryButton = findViewById(R.id.retryButton)

        swipeRefresh.isEnabled = false
        retryButton.setOnClickListener {
            offlineView.visibility = View.GONE
            webView.loadUrl(initialUrl)
        }

        if (savedInstanceState != null) {
            pendingCameraUri = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                savedInstanceState.getParcelable(KEY_PENDING_CAMERA_URI, Uri::class.java)
            } else {
                @Suppress("DEPRECATION")
                savedInstanceState.getParcelable(KEY_PENDING_CAMERA_URI)
            }
        }

        configureWebView()
        val restored = if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState) != null
        } else {
            false
        }
        if (!restored) {
            webView.loadUrl(initialUrl)
        } else {
            isPageLoaded = true
        }
        handleAuthCallbackIntent(intent)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                }
            }
        })
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        if (::webView.isInitialized) {
            webView.saveState(outState)
        }
        pendingCameraUri?.let {
            outState.putParcelable(KEY_PENDING_CAMERA_URI, it)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAuthCallbackIntent(intent)
    }

    private fun handleAuthCallbackIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme == "khaddostock" && data.host == "auth-callback") {
            val state = data.getQueryParameter("state") ?: ""
            val accessToken = data.getQueryParameter("access_token") ?: ""
            val email = data.getQueryParameter("email") ?: ""
            val displayName = data.getQueryParameter("display_name") ?: ""
            val uid = data.getQueryParameter("uid") ?: ""
            val photoUrl = data.getQueryParameter("photo_url") ?: ""

            val payload = JSONObject().apply {
                put("state", state)
                if (accessToken.isNotBlank()) put("accessToken", accessToken)
                if (email.isNotBlank()) put("email", email)
                if (displayName.isNotBlank()) put("displayName", displayName)
                if (uid.isNotBlank()) put("uid", uid)
                if (photoUrl.isNotBlank()) put("photoUrl", photoUrl)
            }
            val payloadStr = payload.toString()
            pendingAuthCallbackJson = payloadStr

            if (isPageLoaded) {
                webView.post {
                    val js = "window.__onAndroidAuthCallback && window.__onAndroidAuthCallback(" +
                        payloadStr + ");"
                    webView.evaluateJavascript(js, null)
                    pendingAuthCallbackJson = null
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = true
            useWideViewPort = true
            loadWithOverviewMode = true
            mediaPlaybackRequiresUserGesture = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            cacheMode = WebSettings.LOAD_DEFAULT
        }
        webView.setLayerType(View.LAYER_TYPE_HARDWARE, null)

        try {
            val cm = CookieManager.getInstance()
            cm.setAcceptCookie(true)
            cm.setAcceptThirdPartyCookies(webView, true)
        } catch (_: Exception) {
        }

        webView.addJavascriptInterface(AndroidBlobBridge(), "AndroidBlobBridge")
        webView.setDownloadListener { url, _, _, _, _ ->
            if (!url.isNullOrBlank() && (url.startsWith("http://") || url.startsWith("https://"))) {
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                    startActivity(intent)
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "ডাউনলোড খোলা যায়নি: \${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val urlStr = request?.url?.toString() ?: return false
                if (
                    urlStr.contains("accounts.google.com") ||
                    urlStr.contains("/__/auth/") ||
                    urlStr.contains("oauth2")
                ) {
                    try {
                        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(urlStr))
                        startActivity(intent)
                    } catch (_: Exception) {
                    }
                    return true
                }
                return false
            }

            override fun shouldInterceptRequest(
                view: WebView?,
                request: WebResourceRequest?
            ): WebResourceResponse? {
                val url = request?.url ?: return null
                if (url.host == "appassets.androidplatform.net") {
                    return assetLoader.shouldInterceptRequest(url)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                isPageLoaded = true
                offlineView.visibility = View.GONE
                val pendingAuth = pendingAuthCallbackJson
                if (pendingAuth != null) {
                    pendingAuthCallbackJson = null
                    view?.evaluateJavascript(
                        "window.__onAndroidAuthCallback && window.__onAndroidAuthCallback(" + pendingAuth + ");",
                        null
                    )
                }
                view?.evaluateJavascript(
                    """
                    (function() {
                        if (window.__androidDownloadHooked) return;
                        window.__androidDownloadHooked = true;
                        window.__androidBlobMap = window.__androidBlobMap || {};

                        if (window.AndroidBlobBridge && window.AndroidBlobBridge.printCurrentPage) {
                            window.print = function() {
                                window.AndroidBlobBridge.printCurrentPage();
                            };
                        }

                        var origCreate = URL.createObjectURL;
                        URL.createObjectURL = function(blob) {
                            var url = origCreate.call(URL, blob);
                            if (blob) {
                                window.__androidBlobMap[url] = blob;
                            }
                            return url;
                        };

                        var handledAnchors = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
                        function handleAnchorDownload(a, ev) {
                            if (!a || !window.AndroidBlobBridge) return false;
                            if (handledAnchors && handledAnchors.has(a)) return true;
                            var href = a.getAttribute('href') || '';
                            var fname = a.getAttribute('download') || '';
                            if (!fname && href.indexOf('blob:') !== 0 && href.indexOf('data:') !== 0) return false;
                            if (!fname) fname = 'khaddo-boraddo-file';

                            if (href.indexOf('data:') === 0) {
                                if (ev && ev.preventDefault) ev.preventDefault();
                                if (handledAnchors) handledAnchors.add(a);
                                window.AndroidBlobBridge.saveBase64File(href, fname, '');
                                return true;
                            }
                            if (href.indexOf('blob:') === 0 && window.__androidBlobMap[href]) {
                                if (ev && ev.preventDefault) ev.preventDefault();
                                if (handledAnchors) handledAnchors.add(a);
                                var b = window.__androidBlobMap[href];
                                var r = new FileReader();
                                r.onloadend = function() {
                                    window.AndroidBlobBridge.saveBase64File(r.result, fname, b.type || '');
                                };
                                r.readAsDataURL(b);
                                return true;
                            }
                            return false;
                        }

                        var origAnchorClick = HTMLAnchorElement.prototype.click;
                        HTMLAnchorElement.prototype.click = function() {
                            if (handleAnchorDownload(this, null)) return;
                            return origAnchorClick.apply(this, arguments);
                        };

                        document.addEventListener('click', function(ev) {
                            var a = ev.target && ev.target.closest ? ev.target.closest('a[download]') : null;
                            if (a) {
                                handleAnchorDownload(a, ev);
                            }
                        }, true);
                    })();
                    """.trimIndent(),
                    null
                )
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.isForMainFrame == true) {
                    offlineView.visibility = View.VISIBLE
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                if (newProgress in 1..99) {
                    progressBar.visibility = View.VISIBLE
                    progressBar.progress = newProgress
                } else {
                    progressBar.visibility = View.GONE
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val originHost = request.origin?.host ?: ""
                val trustedOrigin = originHost == "appassets.androidplatform.net" ||
                    request.origin?.scheme == "https"
                if (!trustedOrigin) {
                    request.deny()
                    return
                }
                val needed = ArrayList<String>()
                if (
                    request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE) &&
                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED
                ) {
                    needed.add(Manifest.permission.CAMERA)
                }
                if (
                    request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE) &&
                    ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
                ) {
                    needed.add(Manifest.permission.RECORD_AUDIO)
                }
                if (needed.isEmpty()) {
                    runOnUiThread { request.grant(request.resources) }
                } else {
                    pendingWebPermissionRequest = request
                    webPermissionLauncher.launch(needed.toTypedArray())
                }
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                fileUploadCallback?.onReceiveValue(null)
                fileUploadCallback = filePathCallback

                val allowMultiple = fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE
                val acceptedTypes = fileChooserParams?.acceptTypes?.toList() ?: emptyList()
                val captureEnabled = fileChooserParams?.isCaptureEnabled == true

                if (captureEnabled) {
                    pendingCaptureAllowMultiple = allowMultiple
                    pendingCaptureMimeTypes = acceptedTypes
                    if (
                        ContextCompat.checkSelfPermission(this@MainActivity, Manifest.permission.CAMERA) ==
                        PackageManager.PERMISSION_GRANTED
                    ) {
                        launchCameraCapture()
                    } else {
                        pendingCaptureMode = true
                        cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
                    }
                    return true
                }

                launchFileOrCombinedChooser(allowMultiple, acceptedTypes, true)
                return true
            }
        }
    }

    inner class AndroidBlobBridge {
        @JavascriptInterface
        fun saveBase64File(base64Data: String, fileName: String, mimeType: String) {
            Thread {
                try {
                    val cleanBase64 = if (base64Data.contains(",")) base64Data.substringAfter(",") else base64Data
                    val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
                    val safeName = if (fileName.isBlank()) "khaddo-boraddo-export.pdf" else fileName
                    val resolvedMime = when {
                        mimeType.isNotBlank() -> mimeType
                        safeName.endsWith(".pdf", ignoreCase = true) -> "application/pdf"
                        safeName.endsWith(".xlsx", ignoreCase = true) -> "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                        safeName.endsWith(".json", ignoreCase = true) -> "application/json"
                        safeName.endsWith(".zip", ignoreCase = true) -> "application/zip"
                        safeName.endsWith(".txt", ignoreCase = true) -> "text/plain"
                        else -> "text/csv"
                    }

                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        val values = ContentValues().apply {
                            put(MediaStore.Downloads.DISPLAY_NAME, safeName)
                            put(MediaStore.Downloads.MIME_TYPE, resolvedMime)
                            put(MediaStore.Downloads.IS_PENDING, 1)
                        }
                        val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                        if (uri != null) {
                            contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
                            values.clear()
                            values.put(MediaStore.Downloads.IS_PENDING, 0)
                            contentResolver.update(uri, values, null, null)
                        }
                    } else {
                        val targetDir = try {
                            val pubDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                            if (!pubDir.exists()) pubDir.mkdirs()
                            pubDir
                        } catch (_: Exception) {
                            getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: filesDir
                        }
                        val outFile = File(targetDir, safeName)
                        FileOutputStream(outFile).use { it.write(bytes) }
                    }
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "ফাইল ডাউনলোড সম্পন্ন: \$safeName", Toast.LENGTH_LONG).show()
                    }
                } catch (e: Exception) {
                    runOnUiThread {
                        Toast.makeText(this@MainActivity, "সেভ ব্যর্থ: \${e.message}", Toast.LENGTH_LONG).show()
                    }
                }
            }.start()
        }

        @JavascriptInterface
        fun openExternalBrowser(targetUrl: String) {
            runOnUiThread {
                try {
                    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl))
                    startActivity(intent)
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "ব্রাউজার খোলা যায়নি: \${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun printCurrentPage() {
            runOnUiThread {
                try {
                    val printManager = getSystemService(Context.PRINT_SERVICE) as PrintManager
                    val adapter = webView.createPrintDocumentAdapter("Khaddo_Boraddo_Report")
                    printManager.print("খাদ্যশস্য_বরাদ্দ_রিপোর্ট", adapter, PrintAttributes.Builder().build())
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "প্রিন্ট শুরু করা যায়নি: \${e.message}", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun getBridgeVersion(): Int {
            return 4
        }

        private fun resolveOfflineStoreFile(storeKey: String): File? {
            val clean = storeKey.replace(Regex("[^a-zA-Z0-9_-]"), "_").take(80)
            if (clean.isBlank()) return null
            val dir = File(filesDir, "khaddo_offline_store")
            if (!dir.exists()) dir.mkdirs()
            return File(dir, "$clean.json")
        }

        @JavascriptInterface
        fun writeOfflineStoreFile(storeKey: String, dataJson: String): Boolean {
            return try {
                synchronized(offlineStoreLock) {
                    val target = resolveOfflineStoreFile(storeKey) ?: return false
                    val tmp = File(target.parentFile, target.name + ".tmp")
                    FileOutputStream(tmp).use { os ->
                        os.write(dataJson.toByteArray(Charsets.UTF_8))
                        os.fd.sync()
                    }
                    if (!tmp.renameTo(target)) {
                        FileOutputStream(target).use { os ->
                            os.write(dataJson.toByteArray(Charsets.UTF_8))
                            os.fd.sync()
                        }
                        tmp.delete()
                    }
                    true
                }
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun readOfflineStoreFile(storeKey: String): String {
            return try {
                synchronized(offlineStoreLock) {
                    val target = resolveOfflineStoreFile(storeKey) ?: return ""
                    if (!target.exists() || !target.isFile) return ""
                    target.readText(Charsets.UTF_8)
                }
            } catch (_: Exception) {
                ""
            }
        }

        @JavascriptInterface
        fun deleteOfflineStoreFile(storeKey: String): Boolean {
            return try {
                synchronized(offlineStoreLock) {
                    val target = resolveOfflineStoreFile(storeKey) ?: return false
                    !target.exists() || target.delete()
                }
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun httpRequest(requestId: String, method: String, urlStr: String, body: String) {
            httpRequestWithHeaders(requestId, method, urlStr, body, "{}")
        }

        private fun isAiStudioProxyHost(host: String): Boolean {
            val h = host.lowercase()
            return h.endsWith(".run.app") || h.contains("ais-pre-") || h.contains("ais-dev-")
        }

        private fun storeSetCookieHeaders(
            requestUrl: String,
            headerFields: Map<String, List<String>>?,
            cookieManager: CookieManager?
        ): Boolean {
            if (headerFields == null) return false
            var sawAuthTokenCookie = false
            val defaultHost = try {
                URL(requestUrl).host.lowercase()
            } catch (_: Exception) {
                ""
            }
            var wroteAnyWebCookie = false
            for ((hdrName, hdrValues) in headerFields) {
                if (hdrName == null || !hdrName.equals("Set-Cookie", ignoreCase = true) || hdrValues == null) {
                    continue
                }
                for (rawCookie in hdrValues) {
                    if (rawCookie.isNullOrBlank()) continue
                    val parts = rawCookie.split(";")
                    val nameVal = parts.firstOrNull()?.trim() ?: continue
                    val eqIdx = nameVal.indexOf('=')
                    if (eqIdx <= 0) continue
                    val cName = nameVal.substring(0, eqIdx).trim()
                    val cVal = nameVal.substring(eqIdx + 1).trim()
                    if (cName.isBlank()) continue

                    var targetDomain = defaultHost
                    var isExpired = false
                    val cleanedParts = ArrayList<String>()
                    cleanedParts.add(nameVal)
                    for (i in 1 until parts.size) {
                        val attr = parts[i].trim()
                        if (attr.isBlank()) continue
                        if (attr.equals("Partitioned", ignoreCase = true)) {
                            continue
                        }
                        if (attr.startsWith("Domain=", ignoreCase = true)) {
                            val d = attr.substringAfter("=").trim().trimStart('.').lowercase()
                            if (d.isNotBlank()) targetDomain = d
                        } else if (attr.equals("Max-Age=0", ignoreCase = true)) {
                            isExpired = true
                        }
                        cleanedParts.add(attr)
                    }

                    if (targetDomain.isNotBlank()) {
                        val domainMap = nativeCookieJar.getOrPut(targetDomain) { ConcurrentHashMap() }
                        if (isExpired) {
                            domainMap.remove(cName)
                        } else {
                            domainMap[cName] = cVal
                            if (cName.equals("__SECURE-aistudio_auth_token", ignoreCase = true) && cVal.isNotBlank()) {
                                sawAuthTokenCookie = true
                            }
                        }
                    }

                    if (cookieManager != null) {
                        try {
                            cookieManager.setCookie(requestUrl, cleanedParts.joinToString("; "))
                            wroteAnyWebCookie = true
                        } catch (_: Exception) {
                        }
                    }
                }
            }
            if (cookieManager != null && wroteAnyWebCookie) {
                try {
                    cookieManager.flush()
                } catch (_: Exception) {
                }
            }
            return sawAuthTokenCookie
        }

        private fun buildCookieHeaderForUrl(targetUrl: String, cookieManager: CookieManager?): String {
            val host = try {
                URL(targetUrl).host.lowercase()
            } catch (_: Exception) {
                ""
            }
            val merged = LinkedHashMap<String, String>()

            if (cookieManager != null) {
                val webCookie = try {
                    cookieManager.getCookie(targetUrl)
                } catch (_: Exception) {
                    null
                }
                if (!webCookie.isNullOrBlank()) {
                    for (pair in webCookie.split(";")) {
                        val p = pair.trim()
                        val idx = p.indexOf('=')
                        if (idx > 0) {
                            merged[p.substring(0, idx).trim()] = p.substring(idx + 1).trim()
                        }
                    }
                }
            }

            if (host.isNotBlank()) {
                for ((domain, map) in nativeCookieJar) {
                    if (host == domain || host.endsWith("." + domain)) {
                        for ((k, v) in map) {
                            merged[k] = v
                        }
                    }
                }
                if (isAiStudioProxyHost(host) && !merged.containsKey("__SECURE-aistudio_auth_flow_may_set_cookies")) {
                    merged["__SECURE-aistudio_auth_flow_may_set_cookies"] = "true"
                }
            }

            if (merged.isEmpty()) return ""
            val out = StringBuilder()
            for ((k, v) in merged) {
                if (out.isNotEmpty()) out.append("; ")
                out.append(k).append('=').append(v)
            }
            return out.toString()
        }

        private fun extractCookieCheckReturnUrl(cookieCheckUrl: String): String? {
            return try {
                val ret = Uri.parse(cookieCheckUrl).getQueryParameter("return_url")
                if (!ret.isNullOrBlank() && (ret.startsWith("https://") || ret.startsWith("http://"))) ret else null
            } catch (_: Exception) {
                null
            }
        }

        private fun isInteractiveGoogleSignInUrl(url: String): Boolean {
            return url.contains("accounts.google.com", ignoreCase = true) ||
                url.contains("/ServiceLogin", ignoreCase = true) ||
                url.contains("accounts.youtube.com", ignoreCase = true)
        }

        @JavascriptInterface
        fun httpRequestWithHeaders(requestId: String, method: String, urlStr: String, body: String, headersJson: String) {
            Thread {
                val resJson = JSONObject()
                try {
                    val originalUrl = urlStr
                    val originalMethod = method.uppercase()
                    val originalBody = body
                    var currentUrl = originalUrl
                    var currentMethod = originalMethod
                    var currentBody = originalBody
                    var sawTokenStage = false
                    var replayedOriginalMethod = false
                    var code = 0
                    var responseText = ""
                    val customHeaders = try {
                        if (headersJson.isNotBlank()) JSONObject(headersJson) else JSONObject()
                    } catch (_: Exception) {
                        JSONObject()
                    }

                    val cookieManager = try {
                        CookieManager.getInstance()
                    } catch (_: Exception) {
                        null
                    }

                    for (hop in 0..10) {
                        val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                            instanceFollowRedirects = false
                            connectTimeout = 30000
                            readTimeout = 135000
                            requestMethod = currentMethod
                            setRequestProperty("Accept", "application/json, text/plain, */*")

                            var hasCookieHeader = false
                            val keys = customHeaders.keys()
                            while (keys.hasNext()) {
                                val hk = keys.next()
                                val hv = customHeaders.optString(hk, "")
                                if (hv.isNotBlank()) {
                                    if (hk.equals("Cookie", ignoreCase = true)) {
                                        hasCookieHeader = true
                                    }
                                    setRequestProperty(hk, hv)
                                }
                            }
                            if (!hasCookieHeader) {
                                val mergedCookie = buildCookieHeaderForUrl(currentUrl, cookieManager)
                                if (mergedCookie.isNotBlank()) {
                                    setRequestProperty("Cookie", mergedCookie)
                                }
                            }

                            if (currentMethod == "POST" || currentMethod == "PUT" || currentMethod == "PATCH") {
                                doOutput = true
                                val explicitCt = customHeaders.optString("Content-Type", "")
                                val contentType = if (explicitCt.isNotBlank()) {
                                    explicitCt
                                } else if (
                                    currentUrl.contains("/api/", ignoreCase = true) ||
                                    (!currentUrl.contains("script.google.com", ignoreCase = true) &&
                                        currentBody.trimStart().startsWith("{"))
                                ) {
                                    "application/json; charset=utf-8"
                                } else {
                                    "text/plain;charset=utf-8"
                                }
                                setRequestProperty("Content-Type", contentType)
                                val bodyBytes = currentBody.toByteArray(Charsets.UTF_8)
                                setFixedLengthStreamingMode(bodyBytes.size)
                                outputStream.use { os ->
                                    os.write(bodyBytes)
                                    os.flush()
                                }
                            }
                        }
                        code = conn.responseCode
                        if (storeSetCookieHeaders(currentUrl, conn.headerFields, cookieManager)) {
                            sawTokenStage = true
                        }

                        if (code in 301..308 && code != 304) {
                            val loc = conn.getHeaderField("Location")
                            conn.disconnect()
                            if (loc.isNullOrBlank()) break
                            var nextUrl = URL(URL(currentUrl), loc).toString()

                            if (isInteractiveGoogleSignInUrl(nextUrl)) {
                                code = 401
                                val errObj = JSONObject().apply {
                                    put("ok", false)
                                    put(
                                        "error",
                                        "APK থেকে AI/সার্ভার অ্যাক্সেসের জন্য মূল অ্যাপে 'Share App' (Anyone with link) চালু করুন অথবা সেটিংস > সোর্স কোড ও APK-তে পাবলিক সার্ভার লিংক দিন।"
                                    )
                                }
                                responseText = errObj.toString()
                                break
                            }

                            if (nextUrl.contains("/__cookie_check.html", ignoreCase = true)) {
                                val host = try {
                                    URL(currentUrl).host.lowercase()
                                } catch (_: Exception) {
                                    ""
                                }
                                if (host.isNotBlank()) {
                                    nativeCookieJar.getOrPut(host) { ConcurrentHashMap() }["__SECURE-aistudio_auth_flow_may_set_cookies"] = "true"
                                }
                                val retUrl = extractCookieCheckReturnUrl(nextUrl)
                                if (!retUrl.isNullOrBlank()) {
                                    nextUrl = retUrl
                                    // Follow the return URL with GET to reach applet-auth-bridge and mint __SECURE-aistudio_auth_token
                                    currentUrl = nextUrl
                                    if (currentMethod != "GET" && currentMethod != "HEAD") {
                                        currentMethod = "GET"
                                        currentBody = ""
                                    }
                                    continue
                                }
                            } else if (
                                nextUrl.contains("aistudio.google.com/applet-auth-bridge", ignoreCase = true) ||
                                nextUrl.contains("__aistudio_auth_token=", ignoreCase = true)
                            ) {
                                sawTokenStage = true
                            }

                            val isSameOriginPathTarget =
                                !nextUrl.contains("aistudio.google.com", ignoreCase = true) &&
                                !nextUrl.contains("__aistudio_auth_token=", ignoreCase = true) &&
                                !nextUrl.contains("__cookie_check.html", ignoreCase = true)

                            val redirectedBackToOriginalUrl =
                                isSameOriginPathTarget &&
                                nextUrl.trimEnd('/') == originalUrl.trimEnd('/')

                            val authCompletedBackToOrigin =
                                (sawTokenStage || redirectedBackToOriginalUrl) &&
                                !replayedOriginalMethod &&
                                originalMethod != "GET" &&
                                originalMethod != "HEAD" &&
                                isSameOriginPathTarget

                            if (authCompletedBackToOrigin) {
                                currentUrl = originalUrl
                                currentMethod = originalMethod
                                currentBody = originalBody
                                replayedOriginalMethod = true
                                continue
                            }

                            currentUrl = nextUrl
                            if (code == 301 || code == 302 || code == 303) {
                                currentMethod = "GET"
                                currentBody = ""
                            }
                            continue
                        }
                        val stream = if (code >= 400) conn.errorStream else conn.inputStream
                        responseText = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                        conn.disconnect()

                        if (
                            currentUrl.contains("/__cookie_check.html", ignoreCase = true) &&
                            responseText.contains("Cookie check", ignoreCase = true)
                        ) {
                            val retUrl = extractCookieCheckReturnUrl(currentUrl)
                            if (!retUrl.isNullOrBlank()) {
                                val host = try {
                                    URL(retUrl).host.lowercase()
                                } catch (_: Exception) {
                                    ""
                                }
                                if (host.isNotBlank()) {
                                    nativeCookieJar.getOrPut(host) { ConcurrentHashMap() }["__SECURE-aistudio_auth_flow_may_set_cookies"] = "true"
                                }
                                currentUrl = retUrl
                                currentMethod = if (originalMethod != "GET" && originalMethod != "HEAD") "GET" else originalMethod
                                currentBody = if (currentMethod == originalMethod) originalBody else ""
                                continue
                            }
                        }

                        if (
                            sawTokenStage &&
                            !replayedOriginalMethod &&
                            originalMethod != "GET" &&
                            originalMethod != "HEAD" &&
                            responseText.trimStart().startsWith("<")
                        ) {
                            currentUrl = originalUrl
                            currentMethod = originalMethod
                            currentBody = originalBody
                            replayedOriginalMethod = true
                            continue
                        }
                        break
                    }
                    resJson.put("ok", code in 200..299)
                    resJson.put("status", code)
                    resJson.put("text", responseText)
                } catch (e: Exception) {
                    resJson.put("ok", false)
                    resJson.put("status", 0)
                    resJson.put("error", e.message ?: "Network error")
                }

                val script = "window.__androidHttpCallback && window.__androidHttpCallback(" +
                    JSONObject.quote(requestId) + ", " + resJson.toString() + ");"
                runOnUiThread {
                    webView.evaluateJavascript(script, null)
                }
            }.start()
        }
    }
}
`;
}

export function generateGitHubActionsWorkflow(config: AndroidAppConfig): string {
  const safeArtifact = config.shortName.replace(/[^a-zA-Z0-9_-]/g, '') || 'KhaddoBoraddo';
  return `name: Build Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest

    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Extract uploaded ZIP (Android APK / Full Source / Web Source)
        run: |
          SELECTED_ZIP=""
          LATEST_TS=-1
          while IFS= read -r z; do
            if unzip -l "$z" 2>/dev/null | grep -qE "settings\.gradle\.kts|package\.json"; then
              TS=$(git log -1 --format="%ct" -- "$z" 2>/dev/null || echo 0)
              TS=\${TS:-0}
              if [ "$TS" -gt "$LATEST_TS" ] 2>/dev/null; then
                LATEST_TS="$TS"
                SELECTED_ZIP="$z"
              elif [ -z "$SELECTED_ZIP" ]; then
                SELECTED_ZIP="$z"
              fi
            fi
          done < <(find . -maxdepth 3 -type f -name "*.zip" 2>/dev/null | sort -V -r)

          if [ -n "$SELECTED_ZIP" ]; then
            echo "Extracting project from $SELECTED_ZIP..."
            rm -rf .extracted_zip_tmp
            unzip -o "$SELECTED_ZIP" -d .extracted_zip_tmp
            if [ -f ".extracted_zip_tmp/settings.gradle.kts" ]; then
              cp -rf .extracted_zip_tmp/. .
              if [ -f ".extracted_zip_tmp/web-source/package.json" ]; then
                echo "FORCED_WEB_DIR=web-source" >> "$GITHUB_ENV"
              fi
            elif [ -f ".extracted_zip_tmp/android/settings.gradle.kts" ]; then
              cp -rf .extracted_zip_tmp/. .
              cp -rf .extracted_zip_tmp/android/. .
              if [ -f ".extracted_zip_tmp/package.json" ]; then
                echo "FORCED_WEB_DIR=." >> "$GITHUB_ENV"
              fi
            else
              NESTED_GRADLE=$(dirname "$(find .extracted_zip_tmp -maxdepth 4 -name "settings.gradle.kts" | head -n 1)")
              if [ -n "$NESTED_GRADLE" ] && [ -f "$NESTED_GRADLE/settings.gradle.kts" ]; then
                cp -rf "$NESTED_GRADLE"/. .
                if [ -f "$NESTED_GRADLE/web-source/package.json" ]; then
                  echo "FORCED_WEB_DIR=web-source" >> "$GITHUB_ENV"
                fi
              elif [ -f ".extracted_zip_tmp/package.json" ]; then
                if [ -d "web-source" ] && [ ! -d "src" ]; then
                  cp -rf .extracted_zip_tmp/. web-source/
                  echo "FORCED_WEB_DIR=web-source" >> "$GITHUB_ENV"
                else
                  cp -rf .extracted_zip_tmp/. .
                  echo "FORCED_WEB_DIR=." >> "$GITHUB_ENV"
                fi
              fi
            fi
            rm -rf .extracted_zip_tmp
          elif [ ! -f "settings.gradle.kts" ] && [ -f "android/settings.gradle.kts" ]; then
            echo "Using nested android/ directory..."
            cp -rf android/. .
          fi

          if [ ! -f "settings.gradle.kts" ] || [ ! -f "app/build.gradle.kts" ]; then
            echo "::error::Android project files not found!"
            ls -la
            exit 1
          fi

      - name: Set up Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Build latest web assets from source
        run: |
          WEB_DIR="\${FORCED_WEB_DIR:-}"
          if [ -z "$WEB_DIR" ]; then
            HAS_ROOT=0
            HAS_WEBSRC=0
            if [ -f "package.json" ] && [ -d "src" ]; then HAS_ROOT=1; fi
            if [ -f "web-source/package.json" ] && [ -d "web-source/src" ]; then HAS_WEBSRC=1; fi
            if [ "$HAS_ROOT" -eq 1 ] && [ "$HAS_WEBSRC" -eq 1 ]; then
              ROOT_TS=$(git log -1 --format="%ct" -- src package.json 2>/dev/null || echo 0)
              WEBSRC_TS=$(git log -1 --format="%ct" -- web-source/src web-source/package.json 2>/dev/null || echo 0)
              ROOT_TS=\${ROOT_TS:-0}
              WEBSRC_TS=\${WEBSRC_TS:-0}
              if [ "$WEBSRC_TS" -ge "$ROOT_TS" ] 2>/dev/null; then
                WEB_DIR="web-source"
              else
                WEB_DIR="."
              fi
            elif [ "$HAS_WEBSRC" -eq 1 ]; then
              WEB_DIR="web-source"
            elif [ "$HAS_ROOT" -eq 1 ]; then
              WEB_DIR="."
            elif [ -f "web-source/package.json" ]; then
              WEB_DIR="web-source"
            elif [ -f "package.json" ]; then
              WEB_DIR="."
            fi
          fi
          if [ -n "$WEB_DIR" ]; then
            echo "Building latest web assets from $WEB_DIR..."
            (cd "$WEB_DIR" && npm install --legacy-peer-deps && npm run build)
            if [ -f "app/src/main/assets/web-seed.json" ]; then
              cp "app/src/main/assets/web-seed.json" /tmp/web-seed.json
            fi
            rm -rf app/src/main/assets
            mkdir -p app/src/main/assets
            cp -rf "$WEB_DIR/dist/." app/src/main/assets/
            if [ -f /tmp/web-seed.json ]; then
              cp /tmp/web-seed.json app/src/main/assets/web-seed.json
            fi
          elif [ ! -f "app/src/main/assets/index.html" ]; then
            echo "::error::Neither web source (package.json) nor pre-built app/src/main/assets/index.html found!"
            exit 1
          fi

      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'

      - name: Setup Gradle 8.9
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.9'

      - name: Accept Android SDK Licenses
        run: yes | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" --licenses > /dev/null 2>&1 || true

      - name: Build Debug APK
        run: gradle assembleDebug --no-daemon --stacktrace

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${safeArtifact}-debug-apk
          path: app/build/outputs/apk/debug/*.apk
`;
}

export function generateProjectReadme(config: AndroidAppConfig): string {
  return `# ${config.appName} — Android APK Project

উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়ের খাদ্যশস্য বরাদ্দ, উপবরাদ্দ, ডিও বই, ডিও ইস্যু, চালান যাচাই এবং নিকোশ ফন্টে ১৫টি রেজিস্টার ও মাসিক রিপোর্ট ব্যবস্থাপনা অ্যাপ।

- **Package ID**: \`${config.packageName}\`
- **Version**: \`${config.versionName}\` (${config.versionCode})

## GitHub-এ ফাইল আপলোড, এডিট ও APK বানানোর ধাপসমূহ
1. আগে থেকে থাকা GitHub রিপোজিটরিতে সরাসরি **.zip আপলোড** করলে (যেমন \`khaddo-boraddo-android-apk.zip\` বা \`khaddo-boraddo-source-code.zip\`) GitHub Actions স্বয়ংক্রিয়ভাবে তা থেকে সর্বশেষ ওয়েব কোড ও Android প্রজেক্ট বিল্ড করে APK তৈরি করবে।
2. আর GitHub-এ কোড সরাসরি এডিট করতে চাইলে কম্পিউটার বা ফোনে \`.zip\` ফাইলটি **Extract / Unzip** করে ভিতরের ফাইল ও ফোল্ডারগুলো (\`src\`, \`public\`, \`app\`, \`.github\`, \`package.json\`) আপলোড করুন অথবা অ্যাপের **«১-ক্লিকে GitHub-এ কোড পুশ করুন»** বাটন ব্যবহার করুন।
3. রিপোজিটরির **Actions** ট্যাবে গিয়ে **Build Android APK** বিল্ড শেষ হলে **Artifacts** থেকে \`app-debug.apk\` ডাউনলোড করে ইনস্টল করুন।
`;
}
