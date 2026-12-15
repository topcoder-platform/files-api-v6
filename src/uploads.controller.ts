import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Redirect,
  Req,
  UseGuards,
} from '@nestjs/common';
import { MemberGuard, MemberRequest } from './auth';
import { CreateUploadDto, ScanUploadDto, SignUploadDto } from './uploads.dto';
import { UploadsService } from './uploads.service';

@Controller('uploads/files')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Get('health')
  health() {
    return { status: 'ok' };
  }

  @Post('sessions')
  @UseGuards(MemberGuard)
  create(@Body() input: CreateUploadDto, @Req() req: MemberRequest) {
    return this.uploads.create(input, req.user);
  }

  @Post('sign')
  @UseGuards(MemberGuard)
  sign(@Body() input: SignUploadDto, @Req() req: MemberRequest) {
    return this.uploads.sign(input, req.user);
  }

  /** Requests the AV scan for a completed forum upload and reports its verdict. */
  @Post('scans')
  @HttpCode(200)
  @UseGuards(MemberGuard)
  scan(@Body() input: ScanUploadDto, @Req() req: MemberRequest) {
    return this.uploads.scan(input.token, req.user);
  }

  @Post('multipart/:token')
  @HttpCode(200)
  @Header('Content-Type', 'application/xml')
  @Header('Cache-Control', 'no-store')
  createMultipart(@Param('token') token: string) {
    return this.uploads.createMultipart(token);
  }

  /** Scan state of a download link; forum UIs poll this while a file is scanned. */
  @Get(':token/status')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  downloadStatus(@Param('token') token: string) {
    return this.uploads.downloadStatus(token);
  }

  @Get(':token')
  @Header('Cache-Control', 'private, no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Redirect()
  async download(@Param('token') token: string) {
    return { url: await this.uploads.download(token), statusCode: 302 };
  }
}
