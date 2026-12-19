#!/usr/bin/env python3
"""Verify the fresh reviewed offline simulator build, cold-launch twice, and capture UI.

No login, live photo, provider call, booking, or physical-device acceptance is run.
This checks the existing offline fixture only, not the approved isolated-HTTPS preflight.
"""
import hashlib
import json
import os
import pathlib
import plistlib
import re
import subprocess
import sys
import time

LOGO_SHA = '16ad3fabe252740fb9ec97316ac63a4b1c4c4648ef333e0a08027c3430bc0fa4'
APPLICATION = '5b22c6caebffc77fd9cee67af6874c8996cc86c8'
APPLICATION_TREE = '03462dba4c090bb9a363c5cf4bc85b93a22bdf6b'
ICON_SHA = '9a6d6b18130fdc35dc94dd116ca1bfdf7c33ca37cc877f6065b802e008705628'
BUNDLE = 'com.orzell.app'
BUILD = '1242'
VERSION = '1.0.0'


def run(*args, timeout=60):
    result = subprocess.run(args, text=True, capture_output=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError(f'{args[0]} failed: {result.stderr[-1500:]}')
    return result.stdout


def verify_build(app, application):
    if (os.environ.get('CI') != 'true'
            or os.environ.get('GITHUB_ACTIONS') != 'true'
            or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted'
            or os.environ.get('EXPO_PUBLIC_API_URL') != 'https://127.0.0.1:9/api'):
        raise ValueError('Offline CI fixture required')
    if run('git', '-C', str(application), 'rev-parse', 'HEAD').strip() != APPLICATION:
        raise ValueError('Reviewed application revision mismatch')
    if (run('git', '-C', str(application), 'rev-parse', 'HEAD^{tree}').strip() != APPLICATION_TREE
            or run('git', '-C', str(application), 'status', '--porcelain', '--untracked-files=no').strip()):
        raise ValueError('Reviewed application tree or tracked source changed')
    icon = application / 'apps/mobile/assets/orzell-ios-icon.png'
    if hashlib.sha256(icon.read_bytes()).hexdigest() != ICON_SHA:
        raise ValueError('Reviewed source icon drift')
    root = pathlib.Path(os.environ['RUNNER_TEMP']).resolve()
    expected = root / 'orzell-ios/Build/Products/Release-iphonesimulator'
    if app.resolve().parent != expected or app.suffix != '.app' or not app.is_dir():
        raise ValueError('Expected fresh simulator build in disposable runner')
    info = plistlib.loads((app / 'Info.plist').read_bytes())
    if (info.get('CFBundleDisplayName') != 'ORZELL'
            or info.get('CFBundleIdentifier') != BUNDLE
            or str(info.get('CFBundleVersion')) != BUILD
            or info.get('CFBundleShortVersionString') != VERSION
            or info.get('CFBundleSupportedPlatforms') != ['iPhoneSimulator']
            or (app / 'embedded.mobileprovision').exists()
            or any(key.startswith(('ORZELLApproved', 'ORZELLUnsignedCandidate')) for key in info)):
        raise ValueError('Unexpected native identity, version, platform or deployment metadata')
    if not (app / 'main.jsbundle').is_file():
        raise ValueError('Self-contained JavaScript missing')
    logos = [p for p in app.rglob('*.jpg') if hashlib.sha256(p.read_bytes()).hexdigest() == LOGO_SHA]
    if len(logos) != 1:
        raise ValueError('Exact original logo missing or duplicated')
    executable = info['CFBundleExecutable']
    if pathlib.Path(executable).name != executable or not (app / executable).is_file():
        raise ValueError('Unexpected executable')
    return executable, hashlib.sha256((app / 'main.jsbundle').read_bytes()).hexdigest(), hashlib.sha256((app / executable).read_bytes()).hexdigest()


def main():
    output = pathlib.Path(sys.argv[2]).resolve()
    output.mkdir(parents=True, exist_ok=True)
    app = pathlib.Path(sys.argv[1]).resolve()
    executable, bundle_sha, executable_sha = verify_build(app, pathlib.Path(sys.argv[3]).resolve())
    devices = json.loads(run('xcrun', 'simctl', 'list', 'devices', 'available', '-j'))['devices']
    candidates = [(runtime, d) for runtime, group in devices.items()
                  for d in group if d.get('isAvailable') and d['name'] == 'iPhone 17 Pro Max' and re.fullmatch(r'com\.apple\.CoreSimulator\.SimRuntime\.iOS-26(?:-\d+)*', runtime)]
    if not candidates:
        raise RuntimeError('No available iPhone 17 Pro Max simulator with iOS 26 runtime')
    candidates.sort(key=lambda item: tuple(map(int, re.findall(r'\d+', item[0].split('.iOS-')[-1]))), reverse=True)
    runtime, device = candidates[0]
    print(f"Selected simulator: {device['name']} / {runtime}", flush=True)
    # Create a disposable device. Never read/erase a pre-existing simulator's state.
    device_type = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17-Pro-Max'
    udid = run('xcrun', 'simctl', 'create', 'ORZELL-P193-disposable', device_type, runtime).strip()
    if not re.fullmatch(r'[0-9A-Fa-f-]{36}', udid):
        raise ValueError('Invalid new simulator identity')
    try:
        run('xcrun', 'simctl', 'boot', udid)
        # Start the display client while the device boots, before waiting for SpringBoard.
        run('open', '-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid)
        print('Simulator display client started; waiting for boot', flush=True)
        run('xcrun', 'simctl', 'bootstatus', udid, '-b', timeout=360)
        print('Simulator boot completed', flush=True)
        run('xcrun', 'simctl', 'install', udid, str(app), timeout=120)
        # Request each appearance on the simulator, without changing application code or claiming visual acceptance.
        for appearance in ('light', 'dark'):
            run('xcrun', 'simctl', 'ui', udid, 'appearance', appearance)
            print(f'Cold launch ({appearance})', flush=True)
            launched = run('xcrun', 'simctl', 'launch', '--terminate-running-process', udid, BUNDLE, timeout=180)
            match = re.search(r': (\d+)\s*$', launched)
            if not match:
                raise RuntimeError('Launch did not return a process identity')
            pid = int(match[1])
            time.sleep(5)
            os.kill(pid, 0)
            command = run('ps', '-p', str(pid), '-o', 'comm=').strip()
            if pathlib.Path(command).name != executable:
                raise RuntimeError('Launched app process no longer running')
            print(f'Capture launch ({appearance})', flush=True)
            screenshot = output / f'ios-launch-{appearance}.png'
            run('xcrun', 'simctl', 'io', udid, 'screenshot', str(screenshot), timeout=120)
            if screenshot.stat().st_size < 1000:
                raise RuntimeError('Simulator screenshot missing image content')
            run('xcrun', 'simctl', 'terminate', udid, BUNDLE)
        evidence = {
            'status': 'PASS', 'scope': 'offline simulator install and two cold launches only (appearance requested, not visually accepted)',
            'sourceRun': os.environ.get('GITHUB_RUN_ID'),
            'application': APPLICATION, 'applicationTree': APPLICATION_TREE, 'buildHarness': os.environ.get('GITHUB_SHA'),
            'bundleIdentifier': BUNDLE, 'version': VERSION, 'build': BUILD, 'originalSourceIconSha256': ICON_SHA,
            'xcode': run('xcodebuild', '-version').strip(), 'appearanceRequested': ['light', 'dark'],
            'jsBundleSha256': bundle_sha, 'executableSha256': executable_sha, 'originalLogoSha256': LOGO_SHA,
            'offlineApiBaseUrl': 'https://127.0.0.1:9/api',
            'device': device['name'], 'runtime': runtime, 'disposableSimulator': True,
            'physicalDeviceAcceptance': False, 'authenticatedJourneyTested': False,
            'screenshotsManuallyReviewed': False, 'referenceScreensAccepted': 0,
            'isolatedHttpsPreflightVerified': False, 'appleSigningOrUploadVerified': False,
        }
        (output / 'simulator-evidence.json').write_text(json.dumps(evidence, indent=2) + '\n')
        print('PASS: fresh ORZELL simulator build installed; both cold launches survived 5 seconds')
        print('Screenshots require separate review; physical device and account/photo journeys remain open')
    except Exception:
        # This runner has no account/photo fixtures. Capture the failure screen,
        # but never turn a timeout into successful application acceptance.
        try:
            run('xcrun', 'simctl', 'io', udid, 'screenshot', str(output / 'ios-launch-failure.png'), timeout=30)
        except Exception:
            print('Failure screenshot unavailable', flush=True)
        raise
    finally:
        try:
            run('xcrun', 'simctl', 'shutdown', udid)
        finally:
            run('xcrun', 'simctl', 'delete', udid)


if __name__ == '__main__':
    main()
