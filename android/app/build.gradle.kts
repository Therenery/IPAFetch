plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val envVersionName = System.getenv("APP_VERSION_NAME")?.trim()?.takeIf { it.isNotEmpty() }
val envVersionCode = System.getenv("APP_VERSION_CODE")?.trim()?.toIntOrNull()

val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")?.trim()
val keystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
val keyAliasValue = System.getenv("ANDROID_KEY_ALIAS")?.trim()
val keyPasswordValue = System.getenv("ANDROID_KEY_PASSWORD")

val keystoreFile = keystorePath?.takeIf { it.isNotEmpty() }?.let(::file)

val hasReleaseSigning = keystoreFile != null &&
    !keystorePassword.isNullOrEmpty() &&
    !keyAliasValue.isNullOrEmpty() &&
    !keyPasswordValue.isNullOrEmpty() &&
    keystoreFile.exists()

android {
    namespace = "com.therenery.ipafetch"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.therenery.ipafetch"
        minSdk = 24
        targetSdk = 35
        versionCode = envVersionCode ?: 16
        versionName = envVersionName ?: "0.6.5"
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = keystoreFile
                storePassword = keystorePassword
                keyAlias = keyAliasValue
                keyPassword = keyPasswordValue
            }
        }
    }

    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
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
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("junit:junit:4.13.2")
}
