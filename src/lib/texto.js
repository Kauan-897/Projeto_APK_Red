// Compara textos sem acento nem maiúsculas.
export const normalize = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Mensagem do banco sem o código interno da trava de assinatura.
export const errorText = (error) => error.message.replace(/^ASSINATURA_INATIVA:\s*/, '');
