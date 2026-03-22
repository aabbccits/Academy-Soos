export interface Course {
  id?: string;
  courseName: string;
  createdAt: any;
}

export interface ClassSetting {
  id?: string;
  courseName: string;
  timeSlot: string;
  platformType: string;
  locationUrl: string;
  passwordPin: string;
  welcomeMessageTemplate: string;
  updatedAt: any;
}

export interface AllowedBank {
  id?: string;
  bankName: string;
  senderNumber: string;
  addedAt: any;
}

export interface Student {
  id?: string;
  name: string;
  email: string;
  whatsappNumber: string;
  courseName: string;
  timeSlot: string;
  feeAmount: number;
  transactionId: string;
  status: string;
  admissionId: string;
  appliedAt: any;
}

export interface BankSmsLog {
  id?: string;
  sender: string;
  messageBody: string;
  receivedAt: any;
  status: 'Unclaimed' | string;
}
