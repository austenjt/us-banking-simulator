import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Header } from './components/header/header';
import { dashboard } from './openui/dashboard';
import { OpenUiPanel } from './openui/openui-panel';

@Component({
  selector: 'app-root',
  imports: [Header, OpenUiPanel],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.css',
})
export class App {
  protected readonly dashboard = dashboard;
}
