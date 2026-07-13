#!/bin/bash
# Full AWS provisioning script for Clinical Scribe
# Run AFTER: aws configure (with your credentials)
# Usage: bash provision_aws.sh <your-domain.com> <your-anthropic-api-key>
set -euo pipefail

DOMAIN="${1:-}"
ANTHROPIC_KEY="${2:-}"
REGION="us-east-1"
APP="clinical-scribe"
KEY_NAME="${APP}-key"
SG_NAME="${APP}-sg"
DB_NAME="clinicalscribe"
DB_USER="csadmin"
DB_PASS="$(openssl rand -base64 20 | tr -dc 'A-Za-z0-9' | head -c 20)"

if [[ -z "$DOMAIN" || -z "$ANTHROPIC_KEY" ]]; then
  echo "Usage: bash provision_aws.sh your.domain.com sk-ant-your-key"
  exit 1
fi

export PATH="$HOME/Library/Python/3.9/bin:$PATH"
echo "=== Using AWS region: $REGION ==="
aws configure set region $REGION

# ── 1. EC2 Key Pair ────────────────────────────────────────────────────────────
echo ""
echo "=== [1/9] Creating EC2 key pair ==="
KEY_FILE="$HOME/.ssh/${KEY_NAME}.pem"
if [[ -f "$KEY_FILE" ]]; then
  echo "Key already exists at $KEY_FILE"
else
  aws ec2 delete-key-pair --key-name "$KEY_NAME" 2>/dev/null || true
  aws ec2 create-key-pair \
    --key-name "$KEY_NAME" \
    --query 'KeyMaterial' \
    --output text > "$KEY_FILE"
  chmod 400 "$KEY_FILE"
  echo "Key saved to $KEY_FILE"
fi

# ── 2. VPC + Subnets ───────────────────────────────────────────────────────────
echo ""
echo "=== [2/9] Getting default VPC ==="
VPC_ID=$(aws ec2 describe-vpcs \
  --filters "Name=isDefault,Values=true" \
  --query "Vpcs[0].VpcId" --output text)
echo "VPC: $VPC_ID"

SUBNET_IDS=$(aws ec2 describe-subnets \
  --filters "Name=vpc-id,Values=$VPC_ID" \
  --query "Subnets[*].SubnetId" --output text | tr '\t' ' ')
SUBNET1=$(echo $SUBNET_IDS | awk '{print $1}')
SUBNET2=$(echo $SUBNET_IDS | awk '{print $2}')
echo "Subnets: $SUBNET1 $SUBNET2"

# ── 3. Security Groups ─────────────────────────────────────────────────────────
echo ""
echo "=== [3/9] Creating security groups ==="

# EC2 security group: 80, 443, 22
EC2_SG_ID=$(aws ec2 describe-security-groups \
  --filters "Name=group-name,Values=${SG_NAME}-ec2" "Name=vpc-id,Values=$VPC_ID" \
  --query "SecurityGroups[0].GroupId" --output text 2>/dev/null || echo "None")

if [[ "$EC2_SG_ID" == "None" || -z "$EC2_SG_ID" ]]; then
  EC2_SG_ID=$(aws ec2 create-security-group \
    --group-name "${SG_NAME}-ec2" \
    --description "Clinical Scribe EC2" \
    --vpc-id "$VPC_ID" \
    --query "GroupId" --output text)
  aws ec2 authorize-security-group-ingress --group-id "$EC2_SG_ID" --protocol tcp --port 22  --cidr 0.0.0.0/0
  aws ec2 authorize-security-group-ingress --group-id "$EC2_SG_ID" --protocol tcp --port 80  --cidr 0.0.0.0/0
  aws ec2 authorize-security-group-ingress --group-id "$EC2_SG_ID" --protocol tcp --port 443 --cidr 0.0.0.0/0
fi
echo "EC2 SG: $EC2_SG_ID"

# RDS security group: 5432 from EC2 SG only (no public access)
RDS_SG_ID=$(aws ec2 describe-security-groups \
  --filters "Name=group-name,Values=${SG_NAME}-rds" "Name=vpc-id,Values=$VPC_ID" \
  --query "SecurityGroups[0].GroupId" --output text 2>/dev/null || echo "None")

if [[ "$RDS_SG_ID" == "None" || -z "$RDS_SG_ID" ]]; then
  RDS_SG_ID=$(aws ec2 create-security-group \
    --group-name "${SG_NAME}-rds" \
    --description "Clinical Scribe RDS (VPC only)" \
    --vpc-id "$VPC_ID" \
    --query "GroupId" --output text)
  aws ec2 authorize-security-group-ingress \
    --group-id "$RDS_SG_ID" \
    --protocol tcp --port 5432 \
    --source-group "$EC2_SG_ID"
fi
echo "RDS SG: $RDS_SG_ID (5432 only from EC2 SG — no public access)"

# ── 4. RDS PostgreSQL ──────────────────────────────────────────────────────────
echo ""
echo "=== [4/9] Creating RDS PostgreSQL instance ==="

# Create DB subnet group
aws rds create-db-subnet-group \
  --db-subnet-group-name "${APP}-subnet-group" \
  --db-subnet-group-description "Clinical Scribe DB subnets" \
  --subnet-ids $SUBNET1 $SUBNET2 2>/dev/null || echo "Subnet group already exists"

RDS_STATUS=$(aws rds describe-db-instances \
  --db-instance-identifier "${APP}-db" \
  --query "DBInstances[0].DBInstanceStatus" --output text 2>/dev/null || echo "not-found")

if [[ "$RDS_STATUS" == "not-found" ]]; then
  aws rds create-db-instance \
    --db-instance-identifier "${APP}-db" \
    --db-instance-class db.t3.micro \
    --engine postgres \
    --engine-version "15.7" \
    --master-username "$DB_USER" \
    --master-user-password "$DB_PASS" \
    --db-name "$DB_NAME" \
    --allocated-storage 20 \
    --storage-type gp2 \
    --vpc-security-group-ids "$RDS_SG_ID" \
    --db-subnet-group-name "${APP}-subnet-group" \
    --no-publicly-accessible \
    --backup-retention-period 7 \
    --no-multi-az \
    --no-deletion-protection
  echo "RDS creating... (takes ~5 minutes)"
else
  echo "RDS already exists, status: $RDS_STATUS"
fi

# ── 5. EC2 Instance ────────────────────────────────────────────────────────────
echo ""
echo "=== [5/9] Launching EC2 instance ==="

# Get latest Ubuntu 24.04 AMI
AMI_ID=$(aws ec2 describe-images \
  --owners 099720109477 \
  --filters \
    "Name=name,Values=ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*" \
    "Name=state,Values=available" \
  --query "sort_by(Images, &CreationDate)[-1].ImageId" \
  --output text)
echo "AMI: $AMI_ID"

INSTANCE_ID=$(aws ec2 describe-instances \
  --filters "Name=tag:Name,Values=${APP}-server" "Name=instance-state-name,Values=running,stopped,pending" \
  --query "Reservations[0].Instances[0].InstanceId" --output text 2>/dev/null || echo "None")

if [[ "$INSTANCE_ID" == "None" || -z "$INSTANCE_ID" ]]; then
  INSTANCE_ID=$(aws ec2 run-instances \
    --image-id "$AMI_ID" \
    --instance-type t3.small \
    --key-name "$KEY_NAME" \
    --security-group-ids "$EC2_SG_ID" \
    --subnet-id "$SUBNET1" \
    --associate-public-ip-address \
    --block-device-mappings '[{"DeviceName":"/dev/sda1","Ebs":{"VolumeSize":20,"VolumeType":"gp3"}}]' \
    --tag-specifications "ResourceType=instance,Tags=[{Key=Name,Value=${APP}-server}]" \
    --query "Instances[0].InstanceId" --output text)
  echo "EC2 instance launched: $INSTANCE_ID"
else
  echo "EC2 instance already exists: $INSTANCE_ID"
fi

# ── 6. Elastic IP ──────────────────────────────────────────────────────────────
echo ""
echo "=== [6/9] Allocating Elastic IP ==="
EXISTING_EIP=$(aws ec2 describe-addresses \
  --filters "Name=tag:Name,Values=${APP}-eip" \
  --query "Addresses[0].AllocationId" --output text 2>/dev/null || echo "None")

if [[ "$EXISTING_EIP" == "None" || -z "$EXISTING_EIP" ]]; then
  ALLOC_ID=$(aws ec2 allocate-address \
    --domain vpc \
    --tag-specifications "ResourceType=elastic-ip,Tags=[{Key=Name,Value=${APP}-eip}]" \
    --query "AllocationId" --output text)
else
  ALLOC_ID="$EXISTING_EIP"
fi

PUBLIC_IP=$(aws ec2 describe-addresses \
  --allocation-ids "$ALLOC_ID" \
  --query "Addresses[0].PublicIp" --output text)

# Wait for instance to be running before associating EIP
echo "Waiting for EC2 to be running..."
aws ec2 wait instance-running --instance-ids "$INSTANCE_ID"
aws ec2 associate-address --instance-id "$INSTANCE_ID" --allocation-id "$ALLOC_ID" 2>/dev/null || true
echo "Public IP: $PUBLIC_IP"

# ── 7. AWS Secrets Manager ─────────────────────────────────────────────────────
echo ""
echo "=== [7/9] Storing secrets in AWS Secrets Manager ==="
SECRET_KEY=$(openssl rand -hex 32)

# Wait for RDS to be available to get endpoint
echo "Waiting for RDS to be available (this can take 5-8 minutes)..."
aws rds wait db-instance-available --db-instance-identifier "${APP}-db"

RDS_ENDPOINT=$(aws rds describe-db-instances \
  --db-instance-identifier "${APP}-db" \
  --query "DBInstances[0].Endpoint.Address" --output text)

DATABASE_URL="postgresql://${DB_USER}:${DB_PASS}@${RDS_ENDPOINT}:5432/${DB_NAME}"

SECRET_VALUE="{\"DATABASE_URL\":\"${DATABASE_URL}\",\"SECRET_KEY\":\"${SECRET_KEY}\",\"ANTHROPIC_API_KEY\":\"${ANTHROPIC_KEY}\"}"

aws secretsmanager create-secret \
  --name "${APP}/prod" \
  --description "Clinical Scribe production secrets" \
  --secret-string "$SECRET_VALUE" 2>/dev/null || \
aws secretsmanager update-secret \
  --secret-id "${APP}/prod" \
  --secret-string "$SECRET_VALUE"

echo "Secrets stored at: ${APP}/prod"

# ── 8. IAM Role for EC2 to read Secrets Manager ───────────────────────────────
echo ""
echo "=== [8/9] Creating IAM role for EC2 ==="
ROLE_NAME="${APP}-ec2-role"

aws iam create-role \
  --role-name "$ROLE_NAME" \
  --assume-role-policy-document '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"ec2.amazonaws.com"},"Action":"sts:AssumeRole"}]}' 2>/dev/null || true

aws iam put-role-policy \
  --role-name "$ROLE_NAME" \
  --policy-name "${APP}-secrets-policy" \
  --policy-document "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"secretsmanager:GetSecretValue\"],\"Resource\":\"arn:aws:secretsmanager:${REGION}:*:secret:${APP}/*\"}]}" 2>/dev/null || true

aws iam create-instance-profile --instance-profile-name "${ROLE_NAME}-profile" 2>/dev/null || true
aws iam add-role-to-instance-profile --instance-profile-name "${ROLE_NAME}-profile" --role-name "$ROLE_NAME" 2>/dev/null || true
aws ec2 associate-iam-instance-profile \
  --instance-id "$INSTANCE_ID" \
  --iam-instance-profile "Name=${ROLE_NAME}-profile" 2>/dev/null || true

# ── 9. Save deploy info ────────────────────────────────────────────────────────
echo ""
echo "=== [9/9] Saving deploy info ==="
cat > ~/clinical-scribe/infrastructure/deploy_info.txt << EOF
INSTANCE_ID=$INSTANCE_ID
PUBLIC_IP=$PUBLIC_IP
RDS_ENDPOINT=$RDS_ENDPOINT
KEY_FILE=$KEY_FILE
DOMAIN=$DOMAIN
AWS_SECRET_NAME=${APP}/prod
REGION=$REGION
EOF

echo ""
echo "================================================================"
echo "  AWS Infrastructure ready!"
echo "================================================================"
echo ""
echo "  EC2 Public IP : $PUBLIC_IP"
echo "  RDS Endpoint  : $RDS_ENDPOINT"
echo "  Secret Name   : ${APP}/prod"
echo "  SSH Key       : $KEY_FILE"
echo ""
echo "  NEXT: Point your domain DNS A record to: $PUBLIC_IP"
echo "  Then run: bash infrastructure/deploy_app.sh"
echo "================================================================"
