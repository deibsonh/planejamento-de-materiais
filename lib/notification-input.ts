import { z } from 'zod';
import { NOTIFICATION_MESSAGE_LIMIT, NOTIFICATION_TITLE_LIMIT } from './model';

export const notificationContentInput = z.object({
  title:z.string().trim().min(5,'O título deve ter de 5 a 60 caracteres').max(NOTIFICATION_TITLE_LIMIT,'O título deve ter de 5 a 60 caracteres'),
  message:z.string().trim().min(10,'A mensagem deve ter de 10 a 500 caracteres').max(NOTIFICATION_MESSAGE_LIMIT,'A mensagem deve ter de 10 a 500 caracteres')
});
