import json
import boto3  # type: ignore
import uuid
import os
from datetime import datetime
from boto3.dynamodb.conditions import Key  # type: ignore

# Initialize AWS clients
dynamodb = boto3.resource('dynamodb')
s3_client = boto3.client('s3')

# Resource Definitions
TABLE_NAME = 'prism-announcements'
table = dynamodb.Table(TABLE_NAME)

# Use the bucket name the user provided, defaulting to prism-media-bucket
BUCKET_NAME = os.environ.get('BUCKET_NAME', 'prism-media-bucket-announcements')


def lambda_handler(event, context):
    try:
        # 1. LOG THE EVENT (Critical for debugging different API types)
        print(f"DEBUG: Received event: {json.dumps(event)}")

        # --- Extract Method and Path (Universal Support) ---
        # REST API format
        http_method = event.get('httpMethod')
        path = event.get('path') or event.get('resource')

        # HTTP API (v2.0) format fallback
        request_context = event.get('requestContext', {})
        if not http_method or not path:
            http_info = request_context.get('http', {})
            http_method = http_method or http_info.get('method')
            path = path or http_info.get('path') or event.get('rawPath')

        # One more check for resource path
        if not path and 'resourcePath' in event:
            path = event['resourcePath']

        if not http_method or not path:
            return build_response(400, {
                'error': 'Missing httpMethod or path',
                'details': 'Ensure you are using a "Proxy" or "Lambda" integration type.'
            })

        # Standardize path: remove trailing slash and handle stage prefixes if necessary
        # Usually path is fine, but let's be robust for /prod/feed vs /feed
        route = path.lower()
        if route.endswith('/'): route = route[:-1]

        # Route requests
        if http_method == 'OPTIONS':
            return build_response(200, {'message': 'CORS Preflight OK'})

        # Standardize for matching: remove leading/trailing slashes
        clean_route = route.strip('/')
        
        # 1. Upload URL (Highest priority)
        if http_method == 'GET' and clean_route.endswith('upload'):
            return get_presigned_url(event)
            
        # 2. Get All / Create (Base routes)
        if clean_route == 'feed' or clean_route == '':
            if http_method == 'GET':
                return get_all_posts(event)
            elif http_method == 'POST':
                return create_post(event)
        
        # 3. Item specific routes (ID in path)
        # If it's PUT or DELETE and we have a path (either 'feed/ID' or just 'ID')
        if clean_route:
            if http_method == 'PUT':
                return update_post(event)
            elif http_method == 'DELETE':
                return delete_post(event)

        # Fallback
        return build_response(404, {'error': f'Route {http_method} {path} not found', 'route_debug': clean_route})

    except Exception as e:
        print(f"Error processing request: {str(e)}")
        return build_response(500, {'error': 'Internal server error', 'details': str(e)})


def get_all_posts(event):
    """Fetch announcements filtered by department"""
    try:
        query_params = event.get('queryStringParameters') or {}
        dept_filter = query_params.get('dept', 'ALL')
        
        response = table.scan()
        posts = response.get('Items', [])
        
        # Filtering logic
        if dept_filter and dept_filter.upper() != 'ALL':
            posts = [p for p in posts if p.get('target_dept') == 'Public' or p.get('target_dept') == dept_filter]
        
        # Sort by creation date descending
        posts.sort(key=lambda x: x.get('created_at', ''), reverse=True)
        
        return build_response(200, posts)
    except Exception as e:
        print(f"Error fetching posts: {str(e)}")
        return build_response(500, {'error': 'Failed to fetch posts', 'details': str(e)})


def create_post(event):
    """Admin/HOD: Create a new announcement post"""
    try:
        body = json.loads(event.get('body', '{}'))
        
        # Required fields
        title = body.get('title')
        content = body.get('content')
        post_type = body.get('type') # 'Placement', 'Workshop', 'General', etc.
        target_dept = body.get('target_dept', 'Public')
        author_id = body.get('author_id', 'Unknown')
        author_name = body.get('author', 'System Admin')
        
        if not title or not content or not post_type:
            return build_response(400, {'error': 'Missing required fields: title, content, type'})

        post_id = str(uuid.uuid4())
        timestamp = datetime.utcnow().isoformat() + "Z"

        new_post = {
            'post_id': post_id,
            'title': title,
            'content': content,
            'type': post_type,
            'target_dept': target_dept,
            'created_at': timestamp,
            'author': author_name,
            'author_id': author_id,
            'action_link': body.get('action_link', ''),
            'media_url': body.get('media_url', '')
        }

        # Save to DynamoDB
        table.put_item(Item=new_post)
        
        return build_response(201, {'message': 'Post created successfully', 'post': new_post})
        
    except json.JSONDecodeError:
        return build_response(400, {'error': 'Invalid JSON in request body'})
    except Exception as e:
        print(f"Error creating post: {str(e)}")
        return build_response(500, {'error': 'Failed to create post', 'details': str(e)})


def delete_post(event):
    """Delete an announcement. Admins can delete all, HODs only their own."""
    try:
        path_params = event.get('pathParameters') or {}
        post_id = path_params.get('post_id')
        
        if not post_id:
            query_params = event.get('queryStringParameters') or {}
            post_id = query_params.get('post_id')
        
        if not post_id:
            return build_response(400, {'error': 'Missing post_id parameter'})

        # Get requestor info (usually from body or authorizer, but UI passes ID for now)
        # In a real app, extract this from event['requestContext']['authorizer']['claims']
        body = json.loads(event.get('body', '{}'))
        requestor_id = body.get('requestor_id')
        requestor_role = body.get('requestor_role')

        # Fetch post to check ownership
        res = table.get_item(Key={'post_id': post_id})
        post = res.get('Item')
        
        if not post:
            return build_response(404, {'error': 'Post not found'})

        # Permission check
        is_admin = requestor_role == 'ADMIN'
        is_owner = post.get('author_id') == requestor_id
        
        if not (is_admin or is_owner):
            return build_response(403, {'error': 'Unauthorized: HODs can only delete their own posts.'})

        table.delete_item(Key={'post_id': post_id})
        
        return build_response(200, {'message': f'Post {post_id} deleted successfully'})
        
    except Exception as e:
        print(f"Error deleting post: {str(e)}")
        return build_response(500, {'error': 'Failed to delete post', 'details': str(e)})


def update_post(event):
    """Admin/HOD: Update an existing announcement post"""
    try:
        # Extract post_id from path
        path_params = event.get('pathParameters') or {}
        post_id = path_params.get('post_id')
        
        if not post_id:
            # Fallback for different API Gateway integrations
            path = event.get('path', '')
            if '/feed/' in path:
                post_id = path.split('/')[-1]
        
        if not post_id:
            return build_response(400, {'error': 'Missing post_id in path'})

        body = json.loads(event.get('body', '{}'))
        
        # Check if post exists
        res = table.get_item(Key={'post_id': post_id})
        existing_post = res.get('Item')
        if not existing_post:
            return build_response(404, {'error': 'Post not found'})

        # Prepare update expression
        # We always set is_edited to true
        update_parts = ["#is_edited = :edited"]
        expr_values = {":edited": True}
        expr_names = {"#is_edited": "is_edited"}
        
        # Map of body fields to DynamoDB attributes
        fields = ['title', 'content', 'type', 'target_dept', 'action_link', 'media_url']
        for f in fields:
            if f in body and body[f] is not None:
                # Use ExpressionAttributeNames (#f) to handle reserved keywords like 'type'
                attr_name = f"#{f}"
                expr_names[attr_name] = f
                update_parts.append(f"{attr_name} = :{f}")
                expr_values[f":{f}"] = body[f]

        update_expr = "SET " + ", ".join(update_parts)

        table.update_item(
            Key={'post_id': post_id},
            UpdateExpression=update_expr,
            ExpressionAttributeValues=expr_values,
            ExpressionAttributeNames=expr_names
        )
        
        return build_response(200, {'message': 'Post updated successfully'})
        
    except Exception as e:
        print(f"Error updating post: {str(e)}")
        return build_response(500, {'error': 'Failed to update post', 'details': str(e)})


def get_presigned_url(event):
    """Admin only: Generate a temporary secure URL to upload a file directly to S3"""
    try:
        query_params = event.get('queryStringParameters') or {}
        file_name = query_params.get('file_name')
        file_type = query_params.get('content_type') or query_params.get('file_type')
        
        if not file_name or not file_type:
            return build_response(400, {'error': 'Missing file_name or content_type parameter in query string'})

        # Clean file name and generate unique key
        safe_name = str(file_name).replace(' ', '_')
        unique_key = f"{uuid.uuid4()}-{safe_name}"

        # Generate presigned URL allowing PUT request
        url = s3_client.generate_presigned_url(
            ClientMethod='put_object',
            Params={
                'Bucket': BUCKET_NAME,
                'Key': unique_key,
                'ContentType': file_type
            },
            ExpiresIn=3600  # URL expires in 1 hour
        )
        
        # The URL where the file will be publicly accessible
        region = os.environ.get('AWS_REGION', 'ap-south-1') # Default to a common region
        public_url = f"https://{BUCKET_NAME}.s3.{region}.amazonaws.com/{unique_key}"

        return build_response(200, {
            'upload_url': url,
            'file_url': public_url,
            'key': unique_key
        })
        
    except Exception as e:
        print(f"Error generating presigned url: {str(e)}")
        return build_response(500, {'error': 'Failed to generate upload URL', 'details': str(e)})


def build_response(status_code, body):
    """Helper method to construct standard API Gateway HTTP response with CORS"""
    return {
        'statusCode': status_code,
        'headers': {
            'Content-Type': 'application/json',
            'Access-Control-Allow-Origin': '*', # Adjust in production
            'Access-Control-Allow-Credentials': True,
            'Access-Control-Allow-Methods': 'OPTIONS,POST,GET,DELETE,PUT',
            'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Amz-Date,X-Api-Key,X-Amz-Security-Token'
        },
        'body': json.dumps(body)
    }
