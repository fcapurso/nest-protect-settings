plugins {
    kotlin("multiplatform")
    kotlin("plugin.serialization")
}

group = "io.github.fcapurso.protect"
version = "0.1.0"

kotlin {
    jvm {
        // Bytecode for Java 17, whichever JDK 17 or later runs the build. A toolchain
        // would need a downloader plugin on machines that have only another JDK.
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
            freeCompilerArgs.add("-Xjdk-release=17")
        }
        testRuns["test"].executionTask.configure {
            useJUnitPlatform()
            // The shared test files live outside this project. Without this, Gradle calls
            // the tests up to date when only a test file changed.
            inputs.dir("../../fixtures/core").withPropertyName("sharedFixtures")
            // The log shows each test and a total, so a run proves how many tests it ran.
            testLogging {
                events("passed", "skipped", "failed")
                showStandardStreams = false
                exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
            }
            afterSuite(KotlinClosure2<TestDescriptor, TestResult, Unit>({ descriptor, result ->
                if (descriptor.parent == null) {
                    println("Kotlin tests: ${result.testCount} run, ${result.successfulTestCount} passed, " +
                        "${result.failedTestCount} failed, ${result.skippedTestCount} skipped")
                }
            }))
        }
    }

    sourceSets {
        commonMain.dependencies {
            implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
            implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.10.2")
        }
        commonTest.dependencies {
            implementation(kotlin("test"))
            implementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
        }
    }
}
