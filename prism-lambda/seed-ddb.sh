# ── Run ALL of these in your AWS CloudShell ─────────────────────────────────
# Departments
aws dynamodb put-item --table-name Departments --region ap-south-1 \
  --item '{"department_id":{"S":"CSE"},"department_name":{"S":"Computer Science and Engineering"}}'

aws dynamodb put-item --table-name Departments --region ap-south-1 \
  --item '{"department_id":{"S":"AIDS"},"department_name":{"S":"Artificial Intelligence and Data Science"}}'

aws dynamodb put-item --table-name Departments --region ap-south-1 \
  --item '{"department_id":{"S":"AIML"},"department_name":{"S":"Artificial Intelligence and Machine Learning"}}'

aws dynamodb put-item --table-name Departments --region ap-south-1 \
  --item '{"department_id":{"S":"ECE"},"department_name":{"S":"Electronics and Communication Engineering"}}'

aws dynamodb put-item --table-name Departments --region ap-south-1 \
  --item '{"department_id":{"S":"IT"},"department_name":{"S":"Information Technology"}}'

# Domains
aws dynamodb put-item --table-name Domains --region ap-south-1 \
  --item '{"domain_id":{"S":"da"},"domain_name":{"S":"Data Analytics"}}'

aws dynamodb put-item --table-name Domains --region ap-south-1 \
  --item '{"domain_id":{"S":"aiml"},"domain_name":{"S":"AI and Machine Learning"}}'

aws dynamodb put-item --table-name Domains --region ap-south-1 \
  --item '{"domain_id":{"S":"cloud"},"domain_name":{"S":"Cloud Computing"}}'

aws dynamodb put-item --table-name Domains --region ap-south-1 \
  --item '{"domain_id":{"S":"devops"},"domain_name":{"S":"DevOps Engineering"}}'

aws dynamodb put-item --table-name Domains --region ap-south-1 \
  --item '{"domain_id":{"S":"cbs"},"domain_name":{"S":"Cybersecurity"}}'
