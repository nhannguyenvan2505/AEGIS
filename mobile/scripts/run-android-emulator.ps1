param(
    [string]$AvdName = 'Pixel_7',
    [string]$DeviceId = 'emulator-5554',
    [string]$Architectures = 'arm64-v8a,x86_64',
    [switch]$BuildOnly
)

$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
if ([IO.Path]::GetPathRoot($projectRoot) -ne 'D:\') {
    throw 'Run this project from drive D so build files stay off drive C.'
}

$buildState = Join-Path $projectRoot '.expo'
$env:GRADLE_USER_HOME = Join-Path $buildState 'gradle-home'
$env:TEMP = Join-Path $buildState 'build-tmp'
$env:TMP = $env:TEMP
$env:npm_config_cache = Join-Path $buildState 'npm-cache'
$env:__UNSAFE_EXPO_HOME_DIRECTORY = Join-Path $buildState 'expo-build-home'
if (!$env:EXPO_PUBLIC_API_URL) {
    $env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:5000/api'
}
$env:AEGIS_LOW_MEMORY_BUILD = '1'
$env:NODE_ENV = 'production'
$env:CI = '1'
$env:NODE_OPTIONS = '--max-old-space-size=2048'
$env:JAVA_TOOL_OPTIONS = '-Xms64m -Xmx768m -XX:MaxMetaspaceSize=384m'
$env:CMAKE_BUILD_PARALLEL_LEVEL = '2'

foreach ($directory in @($env:GRADLE_USER_HOME, $env:TEMP, $env:npm_config_cache, $env:__UNSAFE_EXPO_HOME_DIRECTORY)) {
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
}

if (!$env:JAVA_HOME -or !(Test-Path -LiteralPath (Join-Path $env:JAVA_HOME 'bin\java.exe'))) {
    if (Test-Path -LiteralPath 'C:\Program Files\Java\jdk-17\bin\java.exe') {
        $env:JAVA_HOME = 'C:\Program Files\Java\jdk-17'
    }
    else {
        $adoptium = Get-ChildItem -Path 'C:\Program Files\Eclipse Adoptium\jdk-17*' -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($adoptium) { $env:JAVA_HOME = $adoptium.FullName }
    }
}
if (!$env:ANDROID_HOME -or !(Test-Path -LiteralPath $env:ANDROID_HOME)) {
    if (Test-Path -LiteralPath 'E:\Android_SDK') { $env:ANDROID_HOME = 'E:\Android_SDK' }
    elseif ($env:LOCALAPPDATA -and (Test-Path -LiteralPath (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))) {
        $env:ANDROID_HOME = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
    }
    else { throw 'ANDROID_HOME must point to an installed Android SDK.' }
}
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$emulator = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'

Push-Location $projectRoot
try {
    & npm.cmd run styles
    if ($LASTEXITCODE -ne 0) { throw 'Style generation failed.' }

    if (!(Test-Path -LiteralPath 'android\gradlew.bat')) {
        $packagePath = Join-Path $projectRoot 'package.json'
        $beforePackage = Get-Content -LiteralPath $packagePath -Raw | ConvertFrom-Json
        & npx.cmd expo prebuild --platform android --no-install
        if ($LASTEXITCODE -ne 0) { throw 'Expo Android prebuild failed.' }

        # Preserve the existing Expo Go commands that prebuild replaces.
        $packageText = [IO.File]::ReadAllText($packagePath)
        foreach ($platform in @('android', 'ios')) {
            $original = $beforePackage.scripts.$platform
            if ($original) {
                $generatedEntry = '"' + $platform + '": "expo run:' + $platform + '"'
                $originalEntry = '"' + $platform + '": ' + (ConvertTo-Json -InputObject $original -Compress)
                $packageText = $packageText.Replace($generatedEntry, $originalEntry)
            }
        }
        [IO.File]::WriteAllText($packagePath, $packageText, (New-Object Text.UTF8Encoding($false)))
    }

    # Allow cleartext HTTP strictly for local loopback / emulator bridge (127.0.0.1, 10.0.2.2, localhost)
    # so the standalone release APK works with `adb reverse tcp:5000 tcp:5000` on LDPlayer.
    $xmlDir = Join-Path $projectRoot 'android\app\src\main\res\xml'
    New-Item -ItemType Directory -Force -Path $xmlDir | Out-Null
    $netSecPath = Join-Path $xmlDir 'network_security_config.xml'
    $netSecXml = @"
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">10.0.2.2</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
</network-security-config>
"@
    [IO.File]::WriteAllText($netSecPath, $netSecXml, (New-Object Text.UTF8Encoding($false)))
    $manifestPath = Join-Path $projectRoot 'android\app\src\main\AndroidManifest.xml'
    if (Test-Path -LiteralPath $manifestPath) {
        $manifestText = [IO.File]::ReadAllText($manifestPath)
        if ($manifestText -notmatch 'android:networkSecurityConfig=') {
            $manifestText = $manifestText -replace '<application\b', '<application android:networkSecurityConfig="@xml/network_security_config"'
            [IO.File]::WriteAllText($manifestPath, $manifestText, (New-Object Text.UTF8Encoding($false)))
        }
    }

    # Shorten :app CMake staging path on Windows so Ninja object paths stay under MAX_PATH (260 chars).
    $appBuildGradle = Join-Path $projectRoot 'android\app\build.gradle'
    if (Test-Path -LiteralPath $appBuildGradle) {
        $gradleText = [IO.File]::ReadAllText($appBuildGradle)
        if ($gradleText -notmatch 'buildStagingDirectory') {
            $stagingBlock = "    externalNativeBuild {`n        cmake {`n            buildStagingDirectory = file(`"D:/.cxx`")`n        }`n    }`n    androidResources {"
            $gradleText = $gradleText.Replace('    androidResources {', $stagingBlock)
            [IO.File]::WriteAllText($appBuildGradle, $gradleText, (New-Object Text.UTF8Encoding($false)))
        }
    }

    Push-Location (Join-Path $projectRoot 'android')
    try {
        $gradleArgs = @(
            ':app:assembleRelease',
            "-PreactNativeArchitectures=$Architectures",
            '-Dorg.gradle.parallel=false',
            '-Dorg.gradle.jvmargs=-Xmx2048m -Xms256m -XX:MaxMetaspaceSize=768m',
            '--max-workers', '2', '--console=plain'
        )
        Write-Output "Building APK ($Architectures). Build cache and temporary files are on D."
        & .\gradlew.bat @gradleArgs
        $buildExitCode = $LASTEXITCODE
        & .\gradlew.bat --stop --console=plain
        if ($buildExitCode -ne 0) { throw 'Android emulator build failed.' }
    }
    finally {
        Pop-Location
    }

    $apkPath = Join-Path $projectRoot 'android\app\build\outputs\apk\release\app-release.apk'
    if ($BuildOnly) {
        Write-Output "Standalone x86_64 APK built successfully: $apkPath"
        return
    }

    # Free the build daemon memory before starting the interactive emulator.
    $connectedDevices = & $adb devices
    if (!($connectedDevices -match "^$([regex]::Escape($DeviceId))\s+device$")) {
        if ($connectedDevices -match "^$([regex]::Escape($DeviceId))\s+offline$") {
            Write-Output 'Waiting for the existing emulator to finish starting.'
        }
        else {
            Write-Output "Starting the interactive emulator: $AvdName"
            Start-Process -FilePath $emulator -ArgumentList @('-avd', $AvdName, '-no-snapshot-save') -WindowStyle Normal | Out-Null
        }
    }
    $bootDeadline = (Get-Date).AddMinutes(5)
    do {
        Start-Sleep -Seconds 2
        try { $bootComplete = & $adb -s $DeviceId shell getprop sys.boot_completed 2>$null }
        catch { $bootComplete = '' }
        if ((Get-Date) -gt $bootDeadline) { throw "Emulator $DeviceId did not finish booting." }
    } while (($bootComplete -join '').Trim() -ne '1')

    # The bundled app still uses the local Backend, independently of Metro/Expo Go.
    & $adb -s $DeviceId reverse tcp:5000 tcp:5000
    if ($LASTEXITCODE -ne 0) { throw 'Could not forward the local Backend port to the emulator.' }

    $apkPath = Join-Path $projectRoot 'android\app\build\outputs\apk\release\app-release.apk'
    & $adb -s $DeviceId install -r $apkPath
    if ($LASTEXITCODE -ne 0) { throw 'APK installation failed. Existing app data was preserved.' }
    & $adb -s $DeviceId shell am start -W -n 'com.aegis.mobile/.MainActivity'
    if ($LASTEXITCODE -ne 0) { throw 'Could not launch Farmer App.' }
    Write-Output 'Farmer App is installed and running on the emulator.'
    Write-Output "Standalone x86_64 APK: $apkPath"
    Write-Output 'Metro and Expo Go are not required. Keep the local Backend running for API features.'
}
finally {
    Pop-Location
}
