import json

def lambda_handler(event, context):
    claims = event.get("requestContext", {}) \
                  .get("authorizer", {}) \
                  .get("jwt", {}) \
                  .get("claims", {})

    return {
        "statusCode": 200,
        "body": json.dumps({
            "message": "JWT claims received",
            "claims": claims
        }, indent=2)
    }
