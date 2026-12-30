import { parseReceiptOcrText } from '../src/modules/attachments/attachments.module';
import { simulatePayoffStrategy } from '../src/modules/net-worth/net-worth.module';

describe('Advanced Features (7-module suite)', () => {
  it('parses receipt OCR text for amount, date, and merchant', () => {
    const parsed = parseReceiptOcrText('CAFE MOCHA\nDate: 2026-12-30\nTotal: ₹450.50');
    expect(parsed.detectedMerchant).toBe('CAFE MOCHA');
    expect(parsed.detectedDate).toBe('2026-12-30');
    expect(parsed.detectedAmount).toBe(450.5);
  });

  it('simulates Snowball vs Avalanche debt payoff strategies accurately', () => {
    const loans = [
      { id: '1', personName: 'Small Zero-Interest', balance: 3000, annualInterestPercent: 0 },
      { id: '2', personName: 'High-Interest Loan', balance: 10000, annualInterestPercent: 18 },
    ];

    const snowball = simulatePayoffStrategy(loans, 2500, 'SNOWBALL');
    const avalanche = simulatePayoffStrategy(loans, 2500, 'AVALANCHE');

    expect(snowball.payoffOrder[0]).toBe('Small Zero-Interest');
    expect(avalanche.payoffOrder[0]).toBe('High-Interest Loan');
    expect(avalanche.totalInterestPaid).toBeLessThan(snowball.totalInterestPaid);
  });
});
