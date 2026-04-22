"""
Prism Engine — Persistent Session Store (Amazon DynamoDB)
Uses aioboto3 for asynchronous interaction with DynamoDB.
"""
import os
import json
import uuid
import logging
import aioboto3
from boto3.dynamodb.conditions import Key
from datetime import datetime, timedelta
from typing import Optional, Dict, Any, List, Union
from decimal import Decimal

logger = logging.getLogger("prism.store")

# Configuration
AWS_REGION = os.getenv("AWS_REGION", "ap-south-1")
TABLE_NAME = os.getenv("SESSIONS_TABLE", "PrismSessions")
DOMAINS_TABLE_NAME = os.getenv("DOMAINS_TABLE", "Domains")
SESSION_TTL_HOURS = 24

# Fallback domain IDs if DynamoDB is unreachable
_FALLBACK_DOMAINS = ["aiml", "da", "cloud", "devops", "cbs", "fullstack"]

async def get_domain_ids_from_db() -> list:
    """Fetch valid domain IDs from DynamoDB Domains table.
    
    Returns a list of domain_id strings (e.g. ['aiml', 'cloud', 'da']).
    Falls back to hardcoded list if the table is unreachable.
    """
    try:
        session = aioboto3.Session()
        async with session.resource("dynamodb", region_name=AWS_REGION) as dynamodb:
            table = await dynamodb.Table(DOMAINS_TABLE_NAME)
            response = await table.scan(ProjectionExpression="domain_id")
            items = response.get("Items", [])
            # Handle pagination
            while response.get("LastEvaluatedKey"):
                response = await table.scan(
                    ProjectionExpression="domain_id",
                    ExclusiveStartKey=response["LastEvaluatedKey"]
                )
                items.extend(response.get("Items", []))
            ids = [item["domain_id"] for item in items if "domain_id" in item]
            if ids:
                logger.info(f"Loaded {len(ids)} domains from DynamoDB: {ids}")
                return ids
            logger.warning("Domains table returned empty list. Using fallback.")
            return _FALLBACK_DOMAINS
    except Exception as e:
        logger.error(f"Failed to fetch domains from DynamoDB: {e}. Using fallback list.")
        return _FALLBACK_DOMAINS

# Helper to convert float to Decimal for DynamoDB
def to_decimal(obj):
    if isinstance(obj, float):
        return Decimal(str(obj))
    if isinstance(obj, dict):
        return {k: to_decimal(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [to_decimal(v) for v in obj]
    return obj

# Helper to convert Decimal back to float for JSON/API
def from_decimal(obj):
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, dict):
        return {k: from_decimal(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [from_decimal(v) for v in obj]
    return obj

async def init_db():
    """
    Table creation is typically done via Infrastructure-as-Code (Terraform/CDK) 
    or the deploy.ps1 script, but we log the configuration here.
    """
    logger.info(f"DynamoDB Store initialized: Table={TABLE_NAME}, Region={AWS_REGION}")

async def create_session(roll_no: str, domain: str, user_id: str = "") -> str:
    """Create a new assessment session in DynamoDB."""
    session_id = str(uuid.uuid4())
    now = datetime.utcnow()
    ttl = int((now + timedelta(hours=SESSION_TTL_HOURS)).timestamp())
    
    session_data = {
        "session_id": session_id,
        "user_id": user_id,
        "roll_no": roll_no,
        "domain": domain,
        "stage": "resume",
        "integrity_score": 100,
        "disqualified": False,
        "malpractice_events": [],
        "created_at": now.isoformat(),
        "ttl": ttl  # DynamoDB TTL field
    }

    session = aioboto3.Session()
    async with session.resource("dynamodb", region_name=AWS_REGION) as dynamodb:
        table = await dynamodb.Table(TABLE_NAME)
        await table.put_item(Item=to_decimal(session_data))
    
    return session_id

async def get_session(session_id: str) -> Optional[Dict[str, Any]]:
    """Retrieve a session from DynamoDB."""
    session = aioboto3.Session()
    async with session.resource("dynamodb", region_name=AWS_REGION) as dynamodb:
        table = await dynamodb.Table(TABLE_NAME)
        response = await table.get_item(Key={"session_id": session_id})
        
        if "Item" not in response:
            return None
            
        return from_decimal(response["Item"])

async def update_session(session_id: str, **kwargs: Any) -> bool:
    """Update fields in an existing DynamoDB session."""
    if not kwargs:
        return True
    
    # Construct update expression
    update_expr = "SET "
    expr_attr_names = {}
    expr_attr_values = {}
    
    for i, (k, v) in enumerate(kwargs.items()):
        attr_name = f"#attr{i}"
        attr_val = f":val{i}"
        update_expr += f"{attr_name} = {attr_val}, "
        expr_attr_names[attr_name] = k
        expr_attr_values[attr_val] = to_decimal(v)
    
    # Remove trailing comma
    update_expr = update_expr.rstrip(", ")

    session = aioboto3.Session()
    async with session.resource("dynamodb", region_name=AWS_REGION) as dynamodb:
        table = await dynamodb.Table(TABLE_NAME)
        try:
            await table.update_item(
                Key={"session_id": session_id},
                UpdateExpression=update_expr,
                ExpressionAttributeNames=expr_attr_names,
                ExpressionAttributeValues=expr_attr_values,
                ConditionExpression="attribute_exists(session_id)"
            )
            return True
        except Exception as e:
            logger.error(f"Failed to update session {session_id}: {e}")
            return False

async def delete_session(session_id: str) -> bool:
    """Remove a session from DynamoDB."""
    session = aioboto3.Session()
    async with session.resource("dynamodb", region_name=AWS_REGION) as dynamodb:
        table = await dynamodb.Table(TABLE_NAME)
        await table.delete_item(Key={"session_id": session_id})
        return True

async def list_sessions() -> List[Dict[str, Any]]:
    """Scan all sessions (Use sparingly in production)."""
    session = aioboto3.Session()
    async with session.resource("dynamodb", region_name=AWS_REGION) as dynamodb:
        table = await dynamodb.Table(TABLE_NAME)
        response = await table.scan()
        return from_decimal(response.get("Items", []))
