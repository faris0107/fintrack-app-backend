import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';

@Injectable()
export class MailService {
  constructor(private readonly configService: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(this.configService.get('SMTP_HOST') && this.configService.get('MAIL_FROM'));
  }

  async sendPasswordResetCode(to: string, code: string): Promise<void> {
    const port = Number(this.configService.get('SMTP_PORT') || 587);
    const user = this.configService.get<string>('SMTP_USER');
    const transport = createTransport({
      host: this.configService.get<string>('SMTP_HOST'),
      port,
      secure: port === 465,
      // Refuse to send credentials or reset codes unencrypted outside local development
      requireTLS: port !== 465 && this.configService.get('NODE_ENV') === 'production',
      auth: user ? { user, pass: this.configService.get<string>('SMTP_PASS') } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
    });

    await transport.sendMail({
      from: this.configService.get<string>('MAIL_FROM'),
      to,
      subject: 'Your FinTrack password reset code',
      text: `Use this code in the FinTrack app to choose a new password:\n\n${code}\n\nIt works for 15 minutes. If you did not ask for this, you can ignore this email.`,
    });
  }
}
