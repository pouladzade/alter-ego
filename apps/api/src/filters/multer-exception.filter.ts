import { Catch, ArgumentsHost, ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { MulterError } from 'multer';

/**
 * Maps streaming upload errors from multer to typed HTTP responses. A size
 * limit breach is `413`; any other multer rejection is `400`. The documents
 * service re-validates type/size/name as defense in depth, so this filter only
 * covers the streaming boundary.
 */
@Catch(MulterError)
export class MulterExceptionFilter implements ExceptionFilter {
  catch(exception: MulterError, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const isTooLarge = exception.code === 'LIMIT_FILE_SIZE';
    const status = isTooLarge ? HttpStatus.PAYLOAD_TOO_LARGE : HttpStatus.BAD_REQUEST;
    res.status(status).json({
      code: isTooLarge ? 'PAYLOAD_TOO_LARGE' : 'VALIDATION',
      message: exception.message,
    });
  }
}
