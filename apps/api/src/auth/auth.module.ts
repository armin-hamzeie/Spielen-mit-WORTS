import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AdminGuard, AuthGuard, ContentGuard } from './auth.guard';
import { SmsService } from './sms.service';
import { SessionsService } from './sessions.service';
import { UsersService } from './users.service';

@Global()
@Module({
  controllers: [AuthController],
  providers: [SmsService, SessionsService, UsersService, AuthGuard, AdminGuard, ContentGuard],
  exports: [SessionsService, UsersService, AuthGuard, AdminGuard, ContentGuard],
})
export class AuthModule {}
