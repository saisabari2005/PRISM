import json
import boto3  # type: ignore
from boto3.dynamodb.conditions import Key  # type: ignore
from datetime import datetime, timedelta

# Initialize DynamoDB resource
dynamodb = boto3.resource('dynamodb')
table = dynamodb.Table('UserDomainScores')

def lambda_handler(event, context):
    """
    Lambda function to provide institutional performance trends.
    Groups scores from UserDomainScores by date and returns averages.
    """
    try:
        # 1. Extract timeframe and filters from query parameters
        params = event.get('queryStringParameters', {}) or {}
        timeframe = params.get('timeframe', '1M')
        dept_filter = params.get('department')
        domain_filter = params.get('domain')
        
        # 2. Calculate the historical window start date
        now = datetime.utcnow()
        if timeframe == '1D':
            start_date = now - timedelta(days=1)
        elif timeframe == '1W':
            start_date = now - timedelta(weeks=1)
        elif timeframe == '1M':
            start_date = now - timedelta(days=30)
        elif timeframe == '3M':
            start_date = now - timedelta(days=90)
        elif timeframe == '6M':
            start_date = now - timedelta(days=180)
        elif timeframe == '1Y':
            start_date = now - timedelta(days=365)
        else:
            # Lifetime: Start from Unix epoch
            start_date = datetime(1970, 1, 1)
        
        # Format date for DynamoDB Sort Key comparison (ISO8601)
        iso_start = start_date.isoformat()
        
        # 3. Query the Table via the Global Secondary Index (TrendIndex)
        response = table.query(
            IndexName='TrendIndex',
            KeyConditionExpression=Key('pk_trend').eq('SCORE') & Key('assessed_at').gte(iso_start)
            # Removed ProjectionExpression to fetch department_id and domain_id as well
        )
        
        items = response.get('Items', [])
        
        # 4. Aggregation Logic: Group scores by Day
        daily_data = {}
        for item in items:
            # Apply filters
            if dept_filter and item.get('department_id') != dept_filter:
                continue
            if domain_filter and item.get('domain_id') != domain_filter:
                continue
                
            # Always group by Day (YYYY-MM-DD)
            date_key = item['assessed_at'].split('T')[0]
                
            score = float(item['prism_score'])
            
            if date_key not in daily_data:
                daily_data[date_key] = {'sum': 0.0, 'count': 0}
            
            daily_data[date_key]['sum'] += score
            daily_data[date_key]['count'] += 1
            
        # 5. Prepare final sorted response for Recharts frontend
        result = []
        for date, data in sorted(daily_data.items()):
            avg_score = float(f"{data['sum'] / data['count']:.1f}")
            result.append({
                'date': date,
                'score': avg_score
            })
            
        # 6. Return response with CORS headers
        return {
            'statusCode': 200,
            'headers': {
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Allow-Headers': 'Content-Type,Authorization',
                'Access-Control-Allow-Methods': 'GET,OPTIONS',
                'Content-Type': 'application/json'
            },
            'body': json.dumps(result)
        }
        
    except Exception as e:
        print(f"Error in analytics-trend: {str(e)}")
        return {
            'statusCode': 500,
            'body': json.dumps({
                'message': 'Internal Server Error',
                'error': str(e)
            })
        }
