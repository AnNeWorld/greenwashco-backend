import fetch from 'node-fetch';

async function test() {
  const res = await fetch('http://192.168.1.27:5001/api/orders/6a54c782c0b954c1c4ce080c', {
    headers: {
      'Authorization': 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6IjZhNTQ4OWYzZjk1NDJjNGRiYmY1YTk5ZiIsInJvbGUiOiJjdXN0b21lciIsImlhdCI6MTc4NDA5NTg3NSwiZXhwIjoxODE1NjMxODc1fQ.iYB6hL2daNIpv7z3dzlpPcbGlyM7_rZgVbFumPdtlZ4'
    }
  });
  const data = await res.json();
  console.log(JSON.stringify(data.order.items, null, 2));
}

test();
