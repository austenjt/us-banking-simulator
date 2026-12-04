import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Header } from './components/header/header';
import { layouts } from './openui/library';
import { OpenUiPanel } from './openui/openui-panel';

@Component({
  selector: 'app-root',
  imports: [Header, OpenUiPanel],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.css',
})
export class App {
  protected readonly layouts = layouts;
}
