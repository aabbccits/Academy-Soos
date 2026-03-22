const http = require('http');

const data = JSON.stringify({
  academyId: 'test-academy',
  sender: 'MeezanBank',
  messageBody: 'Rs. 5000 received. TID: 123456789'
});

const options = {
  hostname: 'localhost',
  port: 3000,
  path: '/api/webhook/sms',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': data.length
  }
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

req.write(data);
req.end();
