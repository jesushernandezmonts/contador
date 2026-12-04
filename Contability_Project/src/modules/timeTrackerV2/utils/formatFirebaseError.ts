export interface FormattedFirebaseError {
  isPermissionDenied: boolean;
  title: string;
  message: string;
}

export function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return typeof err === 'string' && err.includes('Missing or insufficient permissions');
  }
  const anyErr = err as { code?: unknown; message?: unknown };
  const code = typeof anyErr.code === 'string' ? anyErr.code : '';
  const msg = typeof anyErr.message === 'string' ? anyErr.message : '';
  return (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('permission-denied')
  );
}

export function formatFirebaseError(
  err: unknown,
  fallbackMessage = 'Ocurrió un error inesperado. Intenta de nuevo.',
): FormattedFirebaseError {
  if (isPermissionDeniedError(err)) {
    return {
      isPermissionDenied: true,
      title: 'Permisos insuficientes',
      message:
        'Tu rol actual no tiene autorización para realizar esta acción. Si necesitas hacer cambios, solicítalo a un Administrador.',
    };
  }
  const msg = err instanceof Error ? err.message : fallbackMessage;
  return {
    isPermissionDenied: false,
    title: 'Error',
    message: msg || fallbackMessage,
  };
}
