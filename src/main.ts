import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { allowLargeBackupUploads } from './common/body-limits';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { runPendingMigrations } from './prisma/db-bootstrap';

async function bootstrap(): Promise<void> {
  runPendingMigrations();

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Rate limits are per client IP, so read the real one from a proxy on this machine (such as
  // ngrok). Set TRUST_PROXY to the proxy's address range when it runs elsewhere.
  app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');

  const apiPrefix = process.env.API_PREFIX || 'api/v1';
  app.setGlobalPrefix(apiPrefix);

  allowLargeBackupUploads(app, apiPrefix);
  app.use(helmet());
  app.enableCors({
    origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : true,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('FinTrack Personal Salary & Finance API')
    .setDescription('Production REST API for personal salary, expenses, loans, reminders, and backups')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup(`${apiPrefix}/docs`, app, document);

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
}

if (process.env.NODE_ENV !== 'test') {
  void bootstrap();
}
