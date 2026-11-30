import { NestFactory } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import http from 'node:http';
import { AuthEmailWorkerModule } from './email/auth-email-worker.module.js';
import { NotificationEmailWorkerModule } from './email/notification-email-worker.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    AuthEmailWorkerModule,
    NotificationEmailWorkerModule,
  ],
})
class CombinedEmailWorkerModule {}

const app = await NestFactory.createApplicationContext(CombinedEmailWorkerModule);
app.enableShutdownHooks();

const port = Number(process.env.WORKER_PORT) || 10001;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ status: 'ok', service: 'basha-vara-email-worker' }));
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Email worker started (auth + notifications) on port ${port}`);
});

const shutdown = async () => {
  server.close();
  await app.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);