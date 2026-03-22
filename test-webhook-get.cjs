const http = require('http');

const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/api/webhook/sms?academyId=test-academy&sender=MeezanBank&messageBody=Rs.%205000%20received.%20TID:%20123456789',
  method: 'GET'
};

const req = http.request(options, res => {
  console.log(`statusCode: ${res.statusCode}`);
  res.on('data', d => {
    process.stdout.write(d);
  });
});

req.on('error', error => {
  console.error(error);
});

req.end();
