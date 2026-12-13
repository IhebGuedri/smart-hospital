import java.net.Inet4Address
import java.net.NetworkInterface

plugins {
    alias(libs.plugins.android.application)
}

// IP Wi-Fi du PC qui compile l'APK : le téléphone (même Wi-Fi) l'utilise pour joindre Spring (8080) et l'IA (8000).
val devHost: String = NetworkInterface.getNetworkInterfaces().toList()
    .filter { it.isUp && !it.isLoopback && !it.isVirtual }
    .sortedByDescending { it.displayName.contains("Wi-Fi", true) || it.displayName.contains("Wireless", true) }
    .flatMap { it.inetAddresses.toList() }
    .filterIsInstance<Inet4Address>()
    .mapNotNull { it.hostAddress }
    .firstOrNull { (it.startsWith("192.168.") && !it.startsWith("192.168.56.")) || it.startsWith("10.") || it.startsWith("172.") }
    ?: "10.0.2.2"

android {
    namespace = "com.example.hospital"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.example.hospital"
        minSdk = 24
        targetSdk = 37
        versionCode = 1
        versionName = "1.0"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "DEV_HOST", "\"$devHost\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            optimization {
                enable = true
                packageScope = setOf("androidx.**")
            }
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }
}

dependencies {
    implementation(libs.androidx.appcompat)
    implementation(libs.material)
    implementation(libs.swiperefreshlayout)
    // Appels HTTP vers Spring (8080) et le service IA (8000)
    implementation(libs.okhttp)
    // Chat en Server-Sent Events (POST /chat/stream)
    implementation(libs.okhttp.sse)
    testImplementation(libs.junit)
    androidTestImplementation(libs.androidx.junit)
    androidTestImplementation(libs.androidx.espresso.core)
}
