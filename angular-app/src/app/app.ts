import { Component, ChangeDetectionStrategy, signal } from '@angular/core';
import { OpenUiRendererComponent, type OpenUIError } from '@openuidev/angular-lang';
import { bankLayout, library } from './openui/library';
import { Header } from './components/header/header';
import { Customer } from './components/customer/customer';
import { PrimaryDealer } from './components/primary-dealer/primary-dealer';
import { FederalReserve } from './components/federal-reserve/federal-reserve';
import { Treasury } from './components/treasury/treasury';
import { TransactionLog } from './components/transaction-log/transaction-log';
import { MoneySupply } from './components/money-supply/money-supply';

@Component({
  selector: 'app-root',
  imports: [
    Header,
    Customer,
    OpenUiRendererComponent,
    PrimaryDealer,
    FederalReserve,
    Treasury,
    TransactionLog,
    MoneySupply,
  ],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.css',
})
export class App {
  protected readonly library = library;
  protected readonly bankLayout = bankLayout;
  protected readonly openUiErrors = signal<OpenUIError[]>([]);
}
