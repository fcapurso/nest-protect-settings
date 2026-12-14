rootProject.name = "protect-android"

pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

// The Kotlin core builds as part of this build. Run everything with the core's wrapper:
// kotlin/gradlew -p android <tasks>
includeBuild("../kotlin")

include(":app")
