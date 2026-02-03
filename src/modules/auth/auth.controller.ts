import { Body, Controller, Post, Request } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import type { Request as RequestType } from 'express';
import { UserAgent } from '../../shared/decorators/user-agent.decorator';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  public async login(
    @Body() loginDto: LoginDto,
    @Request() req: RequestType,
    @UserAgent() userAgent: string
  ) {
    return this.authService.login(req, loginDto, userAgent);
  }

  @Post('register')
  public async register(@Body() registerDto: RegisterDto, @Request() req: RequestType) {
    return this.authService.register(req, registerDto);
  }
}
