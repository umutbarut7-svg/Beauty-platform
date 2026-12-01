#!/bin/bash
set -euo pipefail
umask 077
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
assert "al2023-ami-" in i["Name"] and len(i["BlockDeviceMappings"]) == 1
print(i["RootDeviceName"])
PY
)
fixture_password="Acc218-$(openssl rand -hex 18)!"
{
  printf '#!/bin/bash\nCANDIDATE=%s\nFIXTURE_PASSWORD=%q\n' "$candidate" "$fixture_password"
  tail -n +2 "$bootstrap"
} > "$work/user.sh"
python3 "$expiry" "$(date -u +%FT%TZ)" --bootstrap "$work/user.sh" > "$work/stack.json"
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
aws ec2 describe-instance-credit-specifications --instance-ids "$instance" --query 'InstanceCreditSpecifications[0].CpuCredits' --output text | grep -qx standard
volume=$(python3 - "$work/ec2.json" "$work/schedule.json" "$instance" "$ends" <<'PY'
import json,sys
e=json.load(open(sys.argv[1]))["Reservations"][0]["Instances"][0]
s=json.load(open(sys.argv[2]))
[d]=e["BlockDeviceMappings"]
assert e["InstanceType"]=="t3.medium" and d["Ebs"]["DeleteOnTermination"]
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
