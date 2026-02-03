export class CreatePaymentDto {
  externalPaymentId: string;
  amount: number;
  currency: string;
  payload: any;
}
