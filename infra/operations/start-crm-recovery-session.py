#!/usr/bin/env python3
"""Owner CloudShell: exact encrypted snapshot -> approved host -> encrypted stdin.

No private key path or private-key argument exists. Default is offline.
"""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import stat
import tempfile

ACCOUNT = "926642724499"
REGION = "eu-north-1"
STACK_NAME = "orzell-crm-recovery-20261129-v1"
STACK_RE = re.compile(r"arn:aws:cloudformation:eu-north-1:926642724499:stack/" + STACK_NAME + r"/[0-9a-f-]+")
SOURCE = "c7d1a23ff97c8c918797da2483aa09335f972f0e"
RUNNER_SOURCE = "c8045287ffd4e7e79369fdbd395624e344cfbd97"
RUNNER_SHA256 = "48ce63b5a654cbd8c2b14f0f5dd7f329d79115a31f8bc71afeaab219aefe48d3"
RECEIPT_HELPER_SHA256 = "b3d8c5b1a8cb341cfed8e66cbe95d87c11f6dcd96ef12183621864e4e5568098"
BINDING_SHA256 = "1e36b064fe0dae4b840b44031ca36bc9344de7fb07568fac8bbf51e61cb01861"


def snapshot_binding():
    path = Path(__file__).resolve().parents[2] / ".github/operations/recovery-snapshot-20261129.json"
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != BINDING_SHA256:
        raise ValueError("PINNED_CRM_SNAPSHOT_REQUIRED")
    return json.loads(raw)


def receipt_helper():
    path = Path(__file__).with_name('recovery-result-receipt.py')
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(descriptor, 'rb') as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > 32768:
            raise ValueError('PINNED_OWNER_RECEIPT_HELPER_REQUIRED')
        source = stream.read(32769)
    if len(source) > 32768 or hashlib.sha256(source).hexdigest() != RECEIPT_HELPER_SHA256:
        raise ValueError('PINNED_OWNER_RECEIPT_HELPER_REQUIRED')
    spec = importlib.util.spec_from_file_location('owner_result_receipt', path)
    helper = importlib.util.module_from_spec(spec)
    exec(compile(source, str(path), 'exec'), helper.__dict__)
    return helper


def receipt_binding(stack_id, instance_id, binding):
    return dict(account=ACCOUNT, region=REGION, stackId=stack_id, instanceId=instance_id,
                runnerSource=RUNNER_SOURCE, runnerSha256=RUNNER_SHA256,
                packageSha256=binding["packageSha256"],
                backupId=binding["backupId"], applicationSha=binding["applicationSha"])


def owner_parameters(url, receipt_id, binding):
    # A three-minute capability for ONE version of ciphertext. Never log URL.
    if not isinstance(url, str) or len(url) > 16000 or not url.startswith("https://") or any(c in url for c in "\n\r\x00"):
        raise ValueError("EXACT_ENCRYPTED_SNAPSHOT_URL_REQUIRED")
    if not re.fullmatch(r'[0-9a-f]{32}', receipt_id or ''):
        raise ValueError('VALID_RESULT_RECEIPT_ID_REQUIRED')
    runner = "https://raw.githubusercontent.com/umutbarut7-svg/Beauty-platform/"+RUNNER_SOURCE+"/infra/operations/run-recovery-session.py"
    size = str(binding["packageBytes"])
    body = "\n".join([
        "set -eu", "umask 077", "work=$(mktemp -d /run/orzell-owner-session.XXXXXX)",
        "trap 'rm -rf -- \"$work\"' EXIT HUP INT TERM",
        "curl -fsS --proto '=https' --max-time 60 --max-filesize "+size+" "+shlex.quote(url)+' -o "$work/package.zip"',
        "test \"$(stat -c %s \"$work/package.zip\")\" = "+size,
        "printf '%s  %s\\n' "+shlex.quote(binding["packageSha256"])+' "$work/package.zip" | sha256sum -c -',
        "curl -fsS --proto '=https' --max-time 60 --max-filesize 32768 "+shlex.quote(runner)+' -o "$work/runner.py"',
        "printf '%s  %s\\n' "+shlex.quote(RUNNER_SHA256)+' "$work/runner.py" | sha256sum -c -',
        'install -m 0400 "$work/runner.py" /opt/orzell-recovery-runtime/infra/operations/run-recovery-session.py',
        "echo RECOVERY_RUNNER_STARTING",
        'timeout -k 15 -s TERM 900 env -i PATH=/usr/bin:/bin LANG=C.UTF-8 python3 -u /opt/orzell-recovery-runtime/infra/operations/run-recovery-session.py --start-isolated-session --crm-snapshot --encrypted-package "$work/package.zip" --acknowledge-access-invalidation --result-receipt-id '+receipt_id,
    ])
    return {"command": ["sudo sh -c "+shlex.quote(body)]}


def start():
    if not re.fullmatch(r"[0-9a-f]{40}", SOURCE) or not re.fullmatch(r"[0-9a-f]{64}", RUNNER_SHA256):
        raise ValueError("IMMUTABLE_REVIEWED_RUNNER_REQUIRED")
    helper = receipt_helper()
    import boto3
    from botocore.config import Config
    session = boto3.Session(region_name=REGION)
    if session.client('sts').get_caller_identity()['Account'] != ACCOUNT:
        raise ValueError("OWNER_ACCOUNT_MISMATCH")
    binding = snapshot_binding()
    cfn = session.client('cloudformation')
    stack = cfn.describe_stacks(StackName=STACK_NAME)['Stacks'][0]
    stack_id = stack["StackId"]
    outputs = {v['OutputKey']: v['OutputValue'] for v in stack.get('Outputs', [])}
    instance = outputs.get("InstanceId", "")
    if (not STACK_RE.fullmatch(stack_id) or stack['StackStatus'] != 'CREATE_COMPLETE'
            or outputs.get("RuntimeSource") != SOURCE
            or outputs.get('Purpose') != 'ORZELL_CRM_DISPOSABLE_ISOLATED_RESTORE'
            or not re.fullmatch(r"i-[a-f0-9]{17}", instance)):
        raise ValueError("APPROVED_CRM_RUNTIME_STACK_REQUIRED")
    host = cfn.describe_stack_resource(StackName=stack_id, LogicalResourceId="RecoveryHost")["StackResourceDetail"]
    if host["PhysicalResourceId"] != instance or host["ResourceType"] != "AWS::EC2::Instance":
        raise ValueError("RECOVERY_HOST_STACK_MISMATCH")
    reservations = session.client('ec2').describe_instances(InstanceIds=[instance])['Reservations']
    hosts = [host for reservation in reservations for host in reservation['Instances']]
    if len(hosts) != 1 or hosts[0]["InstanceId"] != instance or hosts[0]["State"]["Name"] != "running":
        raise ValueError("APPROVED_RUNTIME_NOT_RUNNING_NO_RECREATE")
    url = session.client('s3', config=Config(signature_version='s3v4')).generate_presigned_url(
        'get_object', Params={'Bucket': binding["bucket"], 'Key': binding["objectKey"],
                              'VersionId': binding["versionId"]}, ExpiresIn=180)
    receipt = helper.ReceiptStore(Path.home()/'orzell-crm-recovery-results',
                                  receipt_binding(stack_id, instance, binding))
    try:
        parameters = owner_parameters(url, receipt.receipt_id, binding)
        print(json.dumps({'status':'OWNER_RESULT_FILE_RESERVED', 'receiptId':receipt.receipt_id,
                          'resultPath':str(receipt.directory/'result.json'),
                          'observation':'RESULT_NOT_OBSERVED'}), flush=True)
        with tempfile.TemporaryDirectory(prefix='orzell-encrypted-session-') as temporary:
            directory = Path(temporary)
            os.chmod(directory, 0o700)
            path = directory/'parameters.json'
            fd = os.open(path, os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600)
            with os.fdopen(fd,'w') as stream:
                json.dump(parameters,stream)
            # Child stdin remains the owner's terminal. Only allowlisted final
            # result fields go to disk; neither stdin nor a transcript is saved.
            return helper.run_interactive(['aws','ssm','start-session','--region',REGION,'--target',instance,
                '--document-name','AWS-StartInteractiveCommand','--parameters','file://'+str(path)], receipt)
    finally:
        receipt.close()


def main():
    if len(__import__('sys').argv) == 1:
        print(json.dumps({'status':'OFFLINE_NO_ACTION','privateKeyRead':False}))
        return 0
    if __import__('sys').argv[1:] not in (['--start-approved-isolated-restore'], ['--show-last-result']):
        print(json.dumps({'status':'UNSUPPORTED_OWNER_SESSION_ARGUMENTS'}))
        return 2
    try:
        if __import__('sys').argv[1:] == ['--show-last-result']:
            print(json.dumps(receipt_helper().show_last_result(Path.home()/'orzell-crm-recovery-results'), sort_keys=True))
            return 0
        return start()
    except Exception as exc:
        reason = str(exc) if isinstance(exc,ValueError) and re.fullmatch('[A-Z_]{1,100}',str(exc)) else 'OWNER_SESSION_START_FAILED'
        status = 'OWNER_RESULT_READ_REJECTED' if __import__('sys').argv[1:] == ['--show-last-result'] else 'OWNER_SESSION_NOT_STARTED'
        print(json.dumps({'status':status,'reason':reason,'realRecoveryReady':False}))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
