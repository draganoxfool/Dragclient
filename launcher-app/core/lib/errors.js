'use strict';

/**
 * User-ready error type shared by every core call.
 *
 * `message` is shown to the player as-is: it must say what failed and what to
 * do about it. `code` is one of the stable contract codes.
 */
class CoreError extends Error {
  constructor(code, message, cause) {
    super(message);
    this.name = 'CoreError';
    this.code = code;
    if (cause) this.cause = cause;
  }
}

const CODES = Object.freeze([
  'NOT_APPROVED',
  'NO_OWNERSHIP',
  'AUTH_DECLINED',
  'AUTH_EXPIRED',
  'NETWORK',
  'HASH_MISMATCH',
  'JAVA_MISSING',
  'UNKNOWN',
]);

function isCoreError(value) {
  return value instanceof CoreError ||
    (value && value.name === 'CoreError' && typeof value.code === 'string');
}

/** Converts anything thrown by a dependency into a CoreError with a readable message. */
function asCoreError(error, fallbackCode, fallbackMessage) {
  if (isCoreError(error)) return error;
  const detail = error && error.message ? ` (${error.message})` : '';
  return new CoreError(fallbackCode || 'UNKNOWN', (fallbackMessage || 'Something went wrong.') + detail, error);
}

module.exports = { CoreError, CODES, isCoreError, asCoreError };
