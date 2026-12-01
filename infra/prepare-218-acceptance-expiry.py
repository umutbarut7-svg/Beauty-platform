#!/usr/bin/env python3
"""Render the #218 launch and expiry settings without contacting AWS."""

import argparse
import json
from datetime import datetime, timedelta, timezone


def expiry_settings(request_time):
    if request_time.tzinfo is None or request_time.utcoffset() is None:
        raise ValueError("The request timestamp must include a UTC offset.")
    # Leave room for Scheduler's minute precision, delivery and EC2 shutdown.
    expiry = (request_time.astimezone(timezone.utc) + timedelta(
        hours=3, minutes=55
    )).replace(second=0, microsecond=0)
    timestamp = expiry.strftime("%Y-%m-%dT%H:%M:%S")
    host_guard = f"""cat >/etc/systemd/system/orzell-acceptance-expiry.service <<'EOF'
[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl --no-block poweroff
EOF
cat >/etc/systemd/system/orzell-acceptance-expiry.timer <<'EOF'
[Timer]
OnCalendar={timestamp.replace("T", " ")} UTC
Persistent=true
AccuracySec=1s
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now orzell-acceptance-expiry.timer
systemctl is-active --quiet orzell-acceptance-expiry.timer
"""
    return {
        "region": "eu-north-1",
        "httpsOrigin": "https://acceptance-218.orzell.app",
        "sourceCommit": "3dcdb98ef05d1b3592245162765314c618804ded",
        "latestExpiryUtc": timestamp + "Z",
        "instanceProperties": {
            "InstanceType": "t3.medium",
            "CreditSpecification": {"CPUCredits": "standard"},
            "DisableApiTermination": False,
            "InstanceInitiatedShutdownBehavior": "terminate",
        },
        # Apply to the root device name reported by the chosen AMI.
        "rootVolumeProperties": {
            "VolumeType": "gp3",
            "VolumeSize": 30,
            "Encrypted": True,
            "DeleteOnTermination": True,
        },
        # Install before any application bootstrap, with shell errexit active.
        "firstBootExpiryGuard": host_guard,
        "schedulerProperties": {
            "ScheduleExpression": f"at({timestamp})",
            "ScheduleExpressionTimezone": "UTC",
            "FlexibleTimeWindow": {"Mode": "OFF"},
            "Target": {
                "Arn": {"Fn::Sub": "arn:${AWS::Partition}:scheduler:::aws-sdk:ec2:terminateInstances"},
                "RoleArn": {"Fn::GetAtt": ["ExpiryRole", "Arn"]},
                "Input": {"Fn::Sub": '{"InstanceIds":["${AcceptanceInstance}"]}'},
                "RetryPolicy": {
                    "MaximumEventAgeInSeconds": 60,
                    "MaximumRetryAttempts": 1,
                },
            },
        },
        "schedulerRolePolicy": {
            "Version": "2012-10-17",
            "Statement": [{
                "Effect": "Allow",
                "Action": "ec2:TerminateInstances",
                "Resource": {"Fn::Sub": (
                    "arn:${AWS::Partition}:ec2:${AWS::Region}:"
                    "${AWS::AccountId}:instance/${AcceptanceInstance}"
                )},
            }],
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request_time", help="ISO-8601 timestamp of the approved launch request")
    args = parser.parse_args()
    try:
        settings = expiry_settings(datetime.fromisoformat(args.request_time))
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(settings, indent=2))


if __name__ == "__main__":
    main()
