import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Firebase is optional: the plugin fails without its file.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

val appConfig = Properties().apply {
    for (name in listOf("app-config.properties", "app-config.local.properties")) {
        val file = rootProject.file(name)
        if (file.exists()) file.inputStream().use { load(it) }
    }
}

fun appConfig(key: String): String = appConfig.getProperty(key, "").trim()

val keystoreProperties = Properties()
val keystorePropertiesFile = rootProject.file("key.properties")
if (keystorePropertiesFile.exists()) {
    keystorePropertiesFile.inputStream().use { keystoreProperties.load(it) }
}

val hasReleaseSigningConfig = listOf(
    "keyAlias",
    "keyPassword",
    "storeFile",
    "storePassword",
).all { key -> keystoreProperties[key]?.toString()?.isNotBlank() == true }

android {
    namespace = "com.example.saas"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        isCoreLibraryDesugaringEnabled = true
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_11.toString()
    }

    signingConfigs {
        if (hasReleaseSigningConfig) {
            create("release") {
                keyAlias = keystoreProperties["keyAlias"] as String
                keyPassword = keystoreProperties["keyPassword"] as String
                storeFile = file(keystoreProperties["storeFile"] as String)
                storePassword = keystoreProperties["storePassword"] as String
            }
        }
    }

    defaultConfig {
        applicationId = appConfig("applicationId")
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName

        val facebookAppId = appConfig("facebookAppId")
        manifestPlaceholders["appName"] = appConfig("appName")
        manifestPlaceholders["appLinkHost"] = appConfig("appLinkHost")
        manifestPlaceholders["deepLinkScheme"] = appConfig("deepLinkScheme")
        manifestPlaceholders["facebookEnabled"] = facebookAppId.isNotEmpty().toString()
        // "fb" keeps the numeric id a string in the manifest.
        manifestPlaceholders["facebookAppId"] = "fb$facebookAppId"
        manifestPlaceholders["facebookClientToken"] = appConfig("facebookClientToken")
    }

    buildTypes {
        release {
            if (hasReleaseSigningConfig) {
                signingConfig = signingConfigs.getByName("release")
            }
            // Without android/key.properties the build is unsigned; see the
            // message at the end of this file.

            proguardFiles(getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro")
        }
    }
}

dependencies {
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
}

flutter {
    source = "../.."
}

gradle.taskGraph.whenReady {
    val buildsRelease = allTasks.any {
        it.project == project && it.name in listOf("assembleRelease", "bundleRelease")
    }
    if (buildsRelease && !hasReleaseSigningConfig) {
        logger.error(
            "WARNING: this release build is NOT SIGNED and cannot be installed or uploaded, " +
                "because android/key.properties is missing. See docs/ANDROID.md.",
        )
    }
}
