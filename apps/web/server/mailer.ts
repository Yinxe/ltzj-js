// How a registration code reaches its user: real mail over SMTP (nodemailer, loaded lazily so
// an unconfigured server pays nothing for it), or the development fallback that logs the code.

import type { Transporter } from 'nodemailer';
import type { Note } from './middleware.ts';

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

export interface Mailer {
  /** `smtp` once `LTZJ_WEB_SMTP_*` is set; `dev` means the code is logged and returned as devCode. */
  readonly mode: 'smtp' | 'dev';
  /** Sends the code. Throws when SMTP was configured but the mail could not go out. */
  sendCode(email: string, code: string): Promise<void>;
}

export function createMailer(options: { smtp?: SmtpConfig }, note: Note): Mailer {
  if (options.smtp === undefined) {
    return {
      mode: 'dev',
      sendCode: (email, code) => {
        note(`dev: no SMTP configured — ${email} 的注册验证码是 ${code}（也应答在接口的 devCode 里）`);
        return Promise.resolve();
      },
    };
  }
  const smtp = options.smtp;
  let transportPromise: Promise<Transporter> | undefined;
  const transport = async (): Promise<Transporter> => {
    transportPromise ??= import('nodemailer').then((nodemailer) =>
      nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        auth: smtp.user === undefined ? undefined : { user: smtp.user, pass: smtp.pass ?? '' },
      }),
    );
    try {
      return await transportPromise;
    } catch (error) {
      transportPromise = undefined; // a failed dial-up should not be remembered forever
      throw error;
    }
  };
  return {
    mode: 'smtp',
    sendCode: async (email, code) => {
      const mailer = await transport();
      await mailer.sendMail({
        from: smtp.from,
        to: email,
        subject: `LTZJ 控制台注册验证码 ${code}`,
        text: `你的注册验证码是 ${code}，10 分钟内有效。不是你在注册的话，忽略这封邮件就好。`,
      });
    },
  };
}
