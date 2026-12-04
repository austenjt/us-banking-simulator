/** The whole dashboard in OpenUI Lang. Hand-written: no model or backend is involved. */
export const dashboard = `
root = Dashboard([customers, bank, dealer, fed, government], ledger)
customers = Stack([customer1, customer2])
customer1 = CustomerPanel(1)
customer2 = CustomerPanel(2)
bank = BankPanel()
dealer = DealerPanel()
fed = FedPanel()
government = Stack([treasury, moneySupply])
treasury = TreasuryPanel()
moneySupply = MoneySupplyPanel()
ledger = LogPanel()
`.trim();
