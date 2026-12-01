const io = require('socket.io-client');
const socket = io('http://localhost:5001', {
  transports: ['websocket']
});

socket.on('connect', () => {
  console.log('Connected');
  
  // Actually, we can't emit TO a room from the client. The client can only send events to the server.
  // The server's socket.io emits to rooms.
  // Let's just make an HTTP request to an endpoint that creates an order, OR we can add a test endpoint to trigger it.
});
