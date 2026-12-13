#!/usr/bin/env python3
"""Read-only preflight for the temporary ORZELL 1242 acceptance stack."""

import argparse
import datetime as dt
from decimal import Decimal
import json
import re
import subprocess

REGION = "eu-north-1"
STACK = "Orzell1242Acceptance"
CAP = Decimal("0.40")
COST_ITEMS = {"compute", "disk", "ipv4", "registry", "dns", "platform", "transfer", "tax"}
DELETE_TARGET = "arn:aws:scheduler:::aws-sdk:cloudformation:deleteStack"


def verify_cost(quote):
    if set(quote) != COST_ITEMS:
        raise ValueError("Provide all eight USD cost components, including explicit zeros.")
    amounts = [Decimal(str(value)) for value in quote.values()]
    if any(not value.is_finite() or value < 0 for value in amounts):
        raise ValueError("Every cost component must be finite and non-negative.")
    total = sum(amounts, Decimal(0))
    if total <= 0 or total > CAP:
        raise ValueError(f"All-in estimate {total} USD is outside the approved budget.")
    return total


def verify_schedule(schedule, account, started_at):
    if started_at.tzinfo != dt.timezone.utc:
        raise ValueError("The launch window must use UTC.")
    expected_arn = f"arn:aws:scheduler:{REGION}:{account}:schedule/default/{STACK}"
    if schedule["Arn"] != expected_arn or schedule["State"] != "ENABLED":
        raise ValueError("The dedicated Stockholm cleanup schedule must be enabled.")
    if schedule["FlexibleTimeWindow"]["Mode"] != "OFF" or schedule.get("ScheduleExpressionTimezone", "UTC") != "UTC":
        raise ValueError("Cleanup must run at a fixed UTC time.")
    match = re.fullmatch(r"at\((\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})\)", schedule["ScheduleExpression"])
    if not match:
        raise ValueError("Cleanup must use a one-time at() schedule.")
    deadline = dt.datetime.fromisoformat(match.group(1)).replace(tzinfo=dt.timezone.utc)
    if not started_at < deadline <= started_at + dt.timedelta(hours=3, minutes=45):
        raise ValueError("Schedule deletion within 3h45m to reserve 15 minutes for cleanup.")
    target = schedule["Target"]
    expected_role = f"arn:aws:iam::{account}:role/{STACK}Cleanup"
    if (
        target["Arn"] != DELETE_TARGET
        or target["RoleArn"] != expected_role
        or json.loads(target["Input"]) != {"StackName": STACK}
    ):
        raise ValueError("Cleanup target must delete only the dedicated acceptance stack.")
    retry = target.get("RetryPolicy", {})
    if (
        not 1 <= retry.get("MaximumRetryAttempts", 0) <= 5
        or not 60 <= retry.get("MaximumEventAgeInSeconds", 0) <= 600
    ):
        raise ValueError("A bounded retry policy is required.")
    return deadline


def aws_read(*arguments):
    command = ["aws", "--region", REGION, "--output", "json", *arguments]
    return json.loads(subprocess.run(command, check=True, capture_output=True, text=True).stdout)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--account", required=True)
    parser.add_argument("--start-utc", required=True, type=dt.datetime.fromisoformat)
    parser.add_argument("--cost-json", required=True, type=json.loads)
    args = parser.parse_args()
    total = verify_cost(args.cost_json)
    if aws_read("sts", "get-caller-identity")["Account"] != args.account:
        raise ValueError("AWS session is in the wrong account.")
    schedule = aws_read("scheduler", "get-schedule", "--name", STACK)
    deadline = verify_schedule(schedule, args.account, args.start_utc)
    if not dt.datetime.now(dt.timezone.utc) < deadline:
        raise ValueError("The cleanup deadline has already passed.")
    print(f"PASS configured cleanup: {deadline.isoformat()}; estimate {total:.3f} USD.")
    print("Read-only. Confirm cleanup role permission and completed teardown separately.")


if __name__ == "__main__":
    main()
