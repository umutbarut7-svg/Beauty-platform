#!/usr/bin/env python3
"""Render the #218 launch and expiry settings without contacting AWS."""

import argparse
import base64
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

FLEX_TYPES = ("c7i-flex.large", "m7i-flex.large")


def expiry_settings(request_time, instance_type="c7i-flex.large"):
    if instance_type not in FLEX_TYPES:
        raise ValueError("Only reviewed Free Tier Flex instance types are allowed.")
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
            "InstanceType": instance_type,
            "PropagateTagsToVolumeOnCreation": True,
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


def stack_template(request_time, bootstrap, instance_type="c7i-flex.large", availability_zone=None):
    settings = expiry_settings(request_time, instance_type)
    if not bootstrap.startswith("#!/bin/bash\n"):
        raise ValueError("The reviewed bootstrap must start with #!/bin/bash.")
    request_age = datetime.now(timezone.utc) - request_time.astimezone(timezone.utc)
    if not timedelta(0) <= request_age <= timedelta(minutes=5):
        raise ValueError("Generate a launch template immediately before the approved request.")
    user_data = "#!/bin/bash\nset -euo pipefail\n" + settings["firstBootExpiryGuard"]
    user_data += bootstrap.removeprefix("#!/bin/bash\n")
    if len(user_data.encode()) > 16 * 1024:
        raise ValueError("EC2 user data exceeds 16 KiB.")

    def ref(name):
        return {"Ref": name}

    def resource(kind, **properties):
        return {"Type": kind, "Properties": properties}

    resources = {
        "Vpc": resource("AWS::EC2::VPC", CidrBlock="10.218.0.0/24",
                        EnableDnsSupport=True, EnableDnsHostnames=True),
        "InternetGateway": resource("AWS::EC2::InternetGateway"),
        "InternetAttachment": resource("AWS::EC2::VPCGatewayAttachment",
                                       VpcId=ref("Vpc"), InternetGatewayId=ref("InternetGateway")),
        "Subnet": resource(
            "AWS::EC2::Subnet", VpcId=ref("Vpc"), CidrBlock="10.218.0.0/26",
            **({"AvailabilityZone": availability_zone} if availability_zone else {}),
        ),
        "RouteTable": resource("AWS::EC2::RouteTable", VpcId=ref("Vpc")),
        "Route": {
            **resource("AWS::EC2::Route", RouteTableId=ref("RouteTable"),
                       DestinationCidrBlock="0.0.0.0/0", GatewayId=ref("InternetGateway")),
            "DependsOn": "InternetAttachment",
        },
        "SubnetRoute": resource("AWS::EC2::SubnetRouteTableAssociation",
                                RouteTableId=ref("RouteTable"), SubnetId=ref("Subnet")),
        "WebSecurityGroup": resource(
            "AWS::EC2::SecurityGroup",
            GroupDescription="ORZELL #218 isolated HTTPS acceptance",
            VpcId=ref("Vpc"),
            SecurityGroupIngress=[
                {"IpProtocol": "tcp", "FromPort": port, "ToPort": port, "CidrIp": "0.0.0.0/0"}
                for port in (80, 443)
            ],
        ),
        "InstanceMetadata": resource(
            "AWS::EC2::LaunchTemplate",
            LaunchTemplateData={"MetadataOptions": {
                "HttpEndpoint": "enabled", "HttpTokens": "required", "HttpPutResponseHopLimit": 1,
            }},
        ),
        "AcceptanceInstance": {
            **resource(
                "AWS::EC2::Instance",
                **settings["instanceProperties"],
                ImageId=ref("ImageId"),
                LaunchTemplate={
                    "LaunchTemplateId": ref("InstanceMetadata"),
                    "Version": {"Fn::GetAtt": ["InstanceMetadata", "LatestVersionNumber"]},
                },
                BlockDeviceMappings=[{
                    "DeviceName": ref("RootDeviceName"),
                    "Ebs": settings["rootVolumeProperties"],
                }],
                NetworkInterfaces=[{
                    "DeviceIndex": "0", "SubnetId": ref("Subnet"),
                    "AssociatePublicIpAddress": True, "DeleteOnTermination": True,
                    "GroupSet": [ref("WebSecurityGroup")],
                }],
                UserData=base64.b64encode(user_data.encode()).decode(),
                Tags=[{"Key": "Name", "Value": "orzell-218-synthetic-acceptance"}],
            ),
            "DependsOn": ["Route", "SubnetRoute"],
        },
        "ExpiryGroup": resource("AWS::Scheduler::ScheduleGroup"),
        "ExpiryRole": resource(
            "AWS::IAM::Role",
            AssumeRolePolicyDocument={
                "Version": "2012-10-17",
                "Statement": [{
                    "Effect": "Allow",
                    "Principal": {"Service": "scheduler.amazonaws.com"},
                    "Action": "sts:AssumeRole",
                    "Condition": {
                        "StringEquals": {"aws:SourceAccount": ref("AWS::AccountId")},
                        "ArnEquals": {"aws:SourceArn": {"Fn::GetAtt": ["ExpiryGroup", "Arn"]}},
                    },
                }],
            },
            Policies=[{"PolicyName": "TerminateAcceptanceInstance",
                       "PolicyDocument": settings["schedulerRolePolicy"]}],
        ),
        "ExpirySchedule": resource("AWS::Scheduler::Schedule", GroupName=ref("ExpiryGroup"),
                                   **settings["schedulerProperties"]),
    }
    return {
        "AWSTemplateFormatVersion": "2010-09-09",
        "Description": "ORZELL #218 temporary synthetic acceptance. Deploy only in eu-north-1.",
        "Parameters": {
            "ImageId": {"Type": "AWS::EC2::Image::Id"},
            "RootDeviceName": {"Type": "String", "AllowedPattern": "/dev/[a-zA-Z0-9]+"},
        },
        "Resources": resources,
        "Outputs": {
            "PublicIp": {"Value": {"Fn::GetAtt": ["AcceptanceInstance", "PublicIp"]}},
            "InstanceId": {"Value": ref("AcceptanceInstance")},
            "ExpiryUtc": {"Value": settings["latestExpiryUtc"]},
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("request_time", help="ISO-8601 timestamp of the approved launch request")
    parser.add_argument("--bootstrap", type=Path,
                        help="Render a stack from this reviewed, secret-free acceptance bootstrap")
    parser.add_argument("--instance-type", choices=FLEX_TYPES, default=FLEX_TYPES[0])
    parser.add_argument("--availability-zone", choices=("eu-north-1a", "eu-north-1b", "eu-north-1c"))
    args = parser.parse_args()
    try:
        request_time = datetime.fromisoformat(args.request_time)
        settings = (stack_template(request_time, args.bootstrap.read_text(), args.instance_type,
                                   args.availability_zone)
                    if args.bootstrap else expiry_settings(request_time, args.instance_type))
    except ValueError as error:
        parser.error(str(error))
    print(json.dumps(settings, indent=2))


if __name__ == "__main__":
    main()
