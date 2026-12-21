import { Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

@Component({
  selector: 'app-dashboard',
  imports: [TranslatePipe],
  template: `<h2>{{ 'nav.dashboard' | translate }}</h2><p>{{ 'common.comingSoon' | translate }}</p>`,
})
export class Dashboard {}
