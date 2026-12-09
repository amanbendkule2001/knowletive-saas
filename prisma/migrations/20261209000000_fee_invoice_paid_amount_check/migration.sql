DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fee_invoice_paid_amount_check'
  ) THEN
    ALTER TABLE "FeeInvoice" ADD CONSTRAINT "fee_invoice_paid_amount_check" CHECK ("paidAmount" <= "amount");
  END IF;
END $$;
