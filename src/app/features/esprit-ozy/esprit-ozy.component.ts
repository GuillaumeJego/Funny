import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Page « L'esprit OZY » : le nom, les trois slogans et les valeurs de l'appli. */
@Component({
  selector: 'app-esprit-ozy',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './esprit-ozy.component.html',
  styleUrl: './esprit-ozy.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EspritOzyComponent {
  readonly slogans = [
    {
      title: 'Oz sortir',
      icon: '🚀',
      text: "Un apéro, une balade, un concert : propose une sortie ou rejoins celle d'un autre membre, près de chez toi.",
    },
    {
      title: 'Oz rencontrer',
      icon: '🤝',
      text: "Pas besoin de se connaître pour passer un bon moment. Chaque sortie est l'occasion de nouvelles rencontres, et plus si affinités.",
    },
    {
      title: 'Oz partager',
      icon: '✨',
      text: 'Des rires, des découvertes, des souvenirs : ce que l’on vit ensemble se partage, pendant et après la sortie.',
    },
  ];

  readonly values = [
    '🥂 Convivialité',
    '💬 Rencontres',
    '🤲 Partage',
    '🧭 Découverte',
    '⚡ Spontanéité',
    '🌍 Ouverture aux autres',
  ];

  back() {
    history.length > 1 ? history.back() : location.assign('/dashboard');
  }
}
