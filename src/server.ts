import 'dotenv/config';
import http from 'http';
import app from './app';
import { logger } from './utils/logger';
import { Server } from 'socket.io';
import { connectDB } from './config/database';

// Connect to Database
connectDB();

const PORT = process.env.PORT || 5000;

const server = http.createServer(app);

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST']
  }
});

io.on('connection', (socket) => {
  logger.info(`Socket connected: ${socket.id}`);
  
  socket.on('disconnect', () => {
    logger.info(`Socket disconnected: ${socket.id}`);
  });
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    logger.error(`Port ${PORT} is already in use. Stop the existing server process before starting a new one.`);
  } else {
    logger.error('Server error:', err);
  }
  process.exit(1);
});

const shutdown = () => {
  io.close();
  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
});
