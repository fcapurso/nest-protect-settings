// Plugin versions for the whole build. The Android app is a separate build that
// consumes the JVM target of :core, so no Android plugin belongs here.
plugins {
    kotlin("multiplatform") version "2.2.21" apply false
    kotlin("plugin.serialization") version "2.2.21" apply false
}
