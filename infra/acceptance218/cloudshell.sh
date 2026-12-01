#!/bin/bash
set -euo pipefail
umask 077
unset PYTHONOPTIMIZE
export AWS_PAGER="" AWS_DEFAULT_REGION=eu-north-1 AWS_REGION=eu-north-1
candidate=3dcdb98ef05d1b3592245162765314c618804ded
host=acceptance-218.orzell.app
expiry=$1
bootstrap=$2
work=$(mktemp -d)
stack_id=
ready=0
cleanup() {
  local result=$?
  if [[ $ready = 0 && -n $stack_id ]]; then
    aws cloudformation delete-stack --stack-name "$stack_id" >/dev/null ||       printf 'Temizlik isteği başarısız. Yalnız bu stack kimliğini sakla: %s\n' "$stack_id" >&2
  fi
  rm -r -- "$work"
  return "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Require the same ORZELL AWS account as the reviewed GitHub connection.
test "$(aws sts get-caller-identity --query Account --output text)" = 926642724499
# Review previous attempts before authorizing any new spending. Ignore unrelated stacks.
aws cloudformation list-stacks --output json > "$work/stacks.json"
python3 - "$work/stacks.json" > "$work/previous" <<'PY'
import json,re,sys
for stack in json.load(open(sys.argv[1]))["StackSummaries"]:
    if not re.fullmatch(r"orzell-acceptance-218-\d{14}",stack["StackName"]):
        continue
    if stack["StackStatus"] not in ("ROLLBACK_COMPLETE","DELETE_COMPLETE"):
        sys.exit("Existing acceptance stack is not terminal: "+stack["StackName"]+" "+stack["StackStatus"])
    print(stack["StackId"])
PY
test -s "$work/previous"
while IFS= read -r previous; do
  aws cloudformation describe-stack-events --stack-name "$previous" --output json > "$work/events.json"
  python3 - "$work/events.json" <<'PY'
import json,re,sys
events=json.load(open(sys.argv[1]))["StackEvents"]
assert not any(e["ResourceStatus"] in ("DELETE_FAILED","DELETE_SKIPPED") for e in events
               if e["ResourceType"] in ("AWS::EC2::Instance","AWS::EC2::Volume","AWS::EC2::EIP")), "An AWS resource requires manual cleanup verification"
assert not any(re.fullmatch(r"i-[0-9a-f]+",e.get("PhysicalResourceId","")) for e in events
               if e["LogicalResourceId"]=="AcceptanceInstance"), "Previous acceptance instance got an ID; verify its disk and termination before retrying"
PY
done < "$work/previous"
aws ec2 describe-instances --filters 'Name=tag:Name,Values=orzell-218-synthetic-acceptance' \
  'Name=instance-state-name,Values=pending,running,stopping,stopped,shutting-down' --output json > "$work/prior-ec2.json"
aws ec2 describe-volumes --filters 'Name=tag:Purpose,Values=orzell-acceptance-218' --output json > "$work/prior-ebs.json"
python3 - "$work/prior-ec2.json" "$work/prior-ebs.json" <<'PY'
import json,sys
assert not json.load(open(sys.argv[1]))["Reservations"], "An acceptance instance still exists"
assert not json.load(open(sys.argv[2]))["Volumes"], "An acceptance volume still exists"
PY
echo ACCEPTANCE_218_PREVIOUS_STACK_NO_BILLABLE_RESOURCES

# Fail closed unless the current, unchanged plan is active Free with credits.
aws freetier get-account-plan-state --region us-east-1 --output json > "$work/plan.json"
aws ec2 describe-instance-types --instance-types c7i-flex.large m7i-flex.large --output json > "$work/types.json"
aws ec2 describe-availability-zones --filters Name=state,Values=available Name=zone-type,Values=availability-zone --output json > "$work/zones.json"
aws ec2 describe-instance-type-offerings --location-type availability-zone \
  --filters Name=instance-type,Values=c7i-flex.large,m7i-flex.large --output json > "$work/offerings.json"
python3 - "$work" > "$work/selection" <<'PY'
from datetime import datetime,timedelta,timezone
from decimal import Decimal
from pathlib import Path
import json,sys
root=Path(sys.argv[1])
def read(file): return json.loads((root/(file+".json")).read_text())
plan=read("plan")
assert plan["accountId"]=="926642724499" and plan["accountPlanType"]=="FREE" and plan["accountPlanStatus"]=="ACTIVE", "Requires the active AWS Free plan"
expires=datetime.fromisoformat(plan["accountPlanExpirationDate"].replace("Z","+00:00"))
assert expires>datetime.now(timezone.utc)+timedelta(hours=4,minutes=15), "Free plan is too close to expiry"
credits=plan["accountPlanRemainingCredits"]
# Stockholm AWS list rates (2026-12-01): Linux, shared tenancy, on demand.
# Reserve USD 1 of the existing credits against < USD 0.45 estimated consumption.
assert credits["unit"]=="USD" and Decimal(str(credits["amount"]))>=1, "Insufficient verified Free plan credits"
rates={"c7i-flex.large":Decimal("0.09077"),"m7i-flex.large":Decimal("0.10175")}
types={t["InstanceType"]:t for t in read("types")["InstanceTypes"]}
zones={z["ZoneName"] for z in read("zones")["AvailabilityZones"]}
for name, rate in rates.items():
    t=types.get(name,{})
    offered=sorted({a["Location"] for a in read("offerings")["InstanceTypeOfferings"]
                   if a["InstanceType"]==name and a["Location"] in zones})
    eligible=(t.get("FreeTierEligible") is True and t["MemoryInfo"]["SizeInMiB"]>=4096
              and "x86_64" in t["ProcessorInfo"]["SupportedArchitectures"]
              and "on-demand" in t["SupportedUsageClasses"] and "hvm" in t["SupportedVirtualizationTypes"]
              and "ebs" in t["SupportedRootDeviceTypes"])
    if eligible and offered:
        list_cost=4*(rate+Decimal("0.005"))+30*Decimal("0.0836")*4/730
        assert list_cost<Decimal("0.45")
        print(name,offered[0],f"{list_cost:.3f}")
        break
else:
    sys.exit("No Free Tier eligible x86_64 Flex type with 4 GiB in an available Stockholm zone")
PY
read -r instance_type zone list_cost < "$work/selection"
printf 'ACCEPTANCE_218_FREE_PLAN_VERIFIED type=%s zone=%s estimated_credit_use_usd=%s expected_cash_charge_usd=0\n' "$instance_type" "$zone" "$list_cost"
for rr in A AAAA; do
  curl -fsS --max-time 10 "https://dns.google/resolve?name=$host&type=$rr" |     python3 -c 'import json,sys; assert json.load(sys.stdin)["Status"] == 3, "Test host has an existing DNS answer or lookup was inconclusive."'
done
image=$(aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64 --query Parameter.Value --output text)
[[ $image =~ ^ami-[a-f0-9]+$ ]]
aws ec2 describe-images --image-ids "$image" --owners amazon --output json > "$work/image.json"
root=$(python3 - "$work/image.json" <<'PY'
import json,sys
[i] = json.load(open(sys.argv[1]))["Images"]
assert i["State"] == "available" and i["Architecture"] == "x86_64" and i["RootDeviceType"] == "ebs"
assert i["VirtualizationType"] == "hvm" and i["EnaSupport"] is True
assert "al2023-ami-" in i["Name"] and len(i["BlockDeviceMappings"]) == 1
print(i["RootDeviceName"])
PY
)
fixture_password="Acc218-$(openssl rand -hex 18)!"
{
  printf '#!/bin/bash\nCANDIDATE=%s\nFIXTURE_PASSWORD=%q\n' "$candidate" "$fixture_password"
  tail -n +2 "$bootstrap"
} > "$work/user.sh"
python3 "$expiry" "$(date -u +%FT%TZ)" --bootstrap "$work/user.sh" \
  --instance-type "$instance_type" --availability-zone "$zone" > "$work/stack.json"
stack="orzell-acceptance-218-$(date -u +%Y%m%d%H%M%S)"
stack_id=$(aws cloudformation create-stack --stack-name "$stack" --template-body "file://$work/stack.json"   --parameters "ParameterKey=ImageId,ParameterValue=$image" "ParameterKey=RootDeviceName,ParameterValue=$root"   --capabilities CAPABILITY_IAM --timeout-in-minutes 15   --tags Key=Purpose,Value=orzell-acceptance-218 Key=Data,Value=synthetic-only   --query StackId --output text)
printf 'Yalnız kabul stack’i başlatıldı: %s\n' "$stack_id"
if ! timeout 900 aws cloudformation wait stack-create-complete --stack-name "$stack_id"; then
  aws cloudformation describe-stack-events --stack-name "$stack_id"     --query "StackEvents[?ResourceStatus=='CREATE_FAILED'].[LogicalResourceId,ResourceStatusReason]" --output table
  exit 1
fi
aws cloudformation describe-stacks --stack-name "$stack_id" --output json > "$work/created.json"
read -r ip instance ends < <(python3 - "$work/created.json" <<'PY'
import ipaddress,json,sys
s=json.load(open(sys.argv[1]))["Stacks"][0]
o={v["OutputKey"]:v["OutputValue"] for v in s["Outputs"]}
assert ipaddress.ip_address(o["PublicIp"]).version == 4
print(o["PublicIp"],o["InstanceId"],o["ExpiryUtc"])
PY
)
group=$(aws cloudformation describe-stack-resource --stack-name "$stack_id" --logical-resource-id ExpiryGroup --query StackResourceDetail.PhysicalResourceId --output text)
schedule=$(aws scheduler list-schedules --group-name "$group" --query 'Schedules[0].Name' --output text)
aws scheduler get-schedule --name "$schedule" --group-name "$group" --output json > "$work/schedule.json"
aws ec2 describe-instances --instance-ids "$instance" --output json > "$work/ec2.json"
volume=$(python3 - "$work/ec2.json" "$work/schedule.json" "$instance" "$ends" "$instance_type" "$zone" <<'PY'
import json,sys
e=json.load(open(sys.argv[1]))["Reservations"][0]["Instances"][0]
s=json.load(open(sys.argv[2]))
[d]=e["BlockDeviceMappings"]
assert e["InstanceType"]==sys.argv[5] and e["Placement"]["AvailabilityZone"]==sys.argv[6] and d["Ebs"]["DeleteOnTermination"]
assert s["State"]=="ENABLED" and s["ScheduleExpression"]=="at("+sys.argv[4][:-1]+")"
assert s["ScheduleExpressionTimezone"]=="UTC"
assert s["Target"]["Arn"].endswith(":ec2:terminateInstances")
assert json.loads(s["Target"]["Input"])=={"InstanceIds":[sys.argv[3]]}
print(d["Ebs"]["VolumeId"])
PY
)
aws ec2 describe-volumes --volume-ids "$volume" --output json |   python3 -c 'import json,sys; [v]=json.load(sys.stdin)["Volumes"]; assert v["Encrypted"] and v["Size"]==30 and v["VolumeType"]=="gp3"'
aws ec2 describe-instance-attribute --instance-id "$instance" --attribute instanceInitiatedShutdownBehavior   --query InstanceInitiatedShutdownBehavior.Value --output text | grep -qx terminate
printf '\nCloudflare → orzell.app → DNS: yalnız acceptance-218 için A kaydı oluştur.\nIPv4 %s | Proxy: DNS only | TTL: Auto\nUTC sonlandırma: %s\nTLS ve uygulama hazırlanırken bu komut en çok 35 dakika bekler.\n' "$ip" "$ends"
verify_until=$((SECONDS + 2100))
while (( SECONDS < verify_until )); do
  if curl -fsS --max-time 5 --resolve "$host:443:$ip" "https://$host/__acceptance218" -o "$work/proof.json" 2>/dev/null &&
     curl -fsS --max-time 5 "https://$host/api/health/ready" -o "$work/health.json" 2>/dev/null &&
     curl -fsS --max-time 5 "https://$host/.well-known/apple-app-site-association" -o "$work/aasa.json" 2>/dev/null; then
    break
  fi
  sleep 15
done
curl -fsS --max-time 10 "https://dns.google/resolve?name=$host&type=A" | \
  python3 -c 'import json,sys; d=json.load(sys.stdin); assert d["Status"]==0 and [a["data"] for a in d["Answer"] if a["type"]==1]==[sys.argv[1]]' "$ip"
python3 - "$work" "$candidate" "$host" <<'PY'
import json,sys
from pathlib import Path
d=Path(sys.argv[1])
read=lambda name: json.loads((d/name).read_text())
proof=read("proof.json")
assert proof["candidate"]==sys.argv[2] and proof["database"]=="synthetic-only" and proof["historyRows"]==205
assert read("health.json")["status"]=="ready"
assert any(a["appIDs"]==["CDL78S6U9A.com.orzell.app.acceptance218"] and {"/":"/discover/service"} in a["components"]
           for a in read("aasa.json")["applinks"]["details"])
print("Test hizmeti: https://"+sys.argv[3]+"/discover/service?businessId="+proof["businessId"]+"&serviceId="+proof["serviceId"])
PY
ready=1
printf '\nACCEPTANCE_218_ENV_READY\nSentetik kullanıcılar: owner, customer, staff, other @acceptance218.example.test\nGeçici parola (paylaşma): %s\n' "$fixture_password"
printf 'Kabul bittiğinde acceptance-218 DNS kaydını kaldır ve CloudShell’de yalnız bu stack’i sil:\n'
printf 'aws cloudformation delete-stack --region eu-north-1 --stack-name %q\n' "$stack_id"
printf 'Sonlandırmada silinecek şifreli disk: %s\n' "$volume"
