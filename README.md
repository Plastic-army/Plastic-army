# Plastic Army 🪖

Soldaditos de juguete peleando por equipos en un jardín gigante, todos contra todos en la Plaza, la Casa y el Barrio, o 1 contra 1 contra 1 online con amigos. Shooter en primera persona que se juega en el navegador (PC y celular) y se puede instalar como app.

**Jugar:** https://plastic-army.github.io/Plastic-army/ (cuando GitHub Pages esté activado)

## Qué tiene este prototipo
- Mapa **Jardín** (al aire libre): las 4 bases (mesas) están al norte, sur, este y oeste. Cada base tiene un puente directo a la gran mesa redonda del centro y puentes anchos (con cosas para cubrirse) hacia las bases vecinas, pasando por ladrillos en las esquinas. Si te caes al pasto, quedas eliminado.
- **3 cajas sorpresa por partida**, una por vez y siempre en la mesa del centro (avisa arriba 5 s antes): escudo (7 s sin recibir daño), mega granada (mata de un golpe, mucho más alcance) o 200 de vida (se pierde al morir). El escudo y la mega granada se usan con la tecla **F** o el botón ⭐. Los bots también las agarran.
- 3 armas de juguete: **rifle de bolitas**, **escopeta de corchos**, **lanzadardos** (con mirilla), más la **granada de canica**.
- 4 clases: Fusilero, Escudero, Explorador e Ingeniero.
- 4 equipos de 8: Azul (tú + 7 bots), Rojo, Verde y Amarillo (8 bots cada uno). Gana el primero en llegar a 50 eliminaciones.
- Al caer, los soldaditos explotan en confeti (sin sangre).
- Controles de PC (WASD + ratón) y de celular (dos joysticks, disparo automático al apuntar a un enemigo).
- Instalable (PWA) y funciona sin internet después de abrirlo una vez.

## Batalla campal (50 jugadores)
- En **Inicio**, arriba de INICIAR, está **Elegir modo**: *Por equipos* (Jardín) o *Batalla campal*. Al tocar Batalla campal se abre **Elegir mapa**: eliges **Solo** o **Dúos** y uno de los tres mapas (con foto).
- **Plaza** (grande): fuente, juegos, estanque con patitos, arenero, glorieta, cancha y setos.
- **Casa**: casa grande de 2 pisos con dos escaleras y un patio enorme (garaje, invernadero, pileta, casita del árbol).
- **Barrio**: casas a los costados (se puede entrar a todas), calles con autos y una plaza en el medio.
- Todos caen del cielo en un lugar al azar con la **pistolita de bolitas**. Hay armas y canicas tiradas por el mapa que se agarran solas al pasar por encima; quien cae suelta su arma.
- **Tormenta**: el lugar seguro es un círculo que se achica en 5 etapas. Afuera pierdes 1 de vida en cada golpe (los golpes son más seguidos al final). El círculo blanco marca adónde se va a cerrar.
- **Mapa chico** abajo a la izquierda: muestra la tormenta, la próxima zona, a ti y a tu compañero.
- **Dúos**: si te eliminan queda tu chapita; si tu compañero pasa por arriba, vuelves cayendo del cielo con 50 de vida (una sola vez). Mientras esperas, ves a tu compañero.
- No se vuelve a aparecer de otra forma: gana el último soldadito (o dúo) en pie.

## Cuenta de invitado
- La primera vez, después de la pantalla de carga, el juego te pide **crear tu cuenta** (obligatorio). Por ahora solo como **invitado**: sin mail ni contraseña.
- Eliges **nombre de usuario** (3 a 14 letras o números, con 🎲 para uno al azar), **avatar** y **color favorito**. El nombre pasa por un filtro de malas palabras y no deja poner números largos (como un teléfono).
- Recibes un **ID de 10 números** (como en otros shooters) que se ve en tu perfil, arriba a la izquierda del lobby, con botón para copiarlo. Sirve para agregar amigos más adelante.
- El perfil muestra partidas, victorias y eliminaciones, y deja cambiar nombre, avatar o color (el ID no cambia).
- En el **PvP online** juegas con el nombre y el avatar de tu cuenta.
- Se guarda en este aparato (`localStorage`, clave `plasticArmy.account.v1`). Si se borran los datos del navegador, se pierde.

## PvP online (1 vs 1 vs 1)
- En **Elegir modo** toca **PvP online** y toca **Crear sala** (juegas con el nombre de tu cuenta): aparece un **código de 5 letras** y un **link** (con botones para copiarlo o compartirlo por WhatsApp).
- Tus amigos abren el link (o escriben el código y tocan **Unirse**). Entran hasta 3. Con 2 ya se puede jugar; el que creó la sala toca **EMPEZAR**.
- Mapa **Cubos**: una zona plana llena de cubos de juguete para cubrirse (algunos se pueden subir saltando) y una torre en el medio.
- Cada uno tiene **2 armas**: rifle de bolitas y escopeta de corchos. Al caer vuelves a los 3 segundos en otro lugar. Gana el primero en llegar a **10 eliminaciones**.
- **Hace falta internet sí o sí**: sin conexión el modo no deja entrar, y si se corta en la partida te avisa y te saca.
- Cómo funciona: los jugadores se conectan directo entre ellos (WebRTC con [PeerJS](https://peerjs.com/), `lib/peerjs.min.js`); el servidor gratis de PeerJS solo sirve para encontrarse con el código. El que crea la sala hace de árbitro (lleva la vida y los puntos). Se usa el nombre y el avatar de tu cuenta de invitado.

## Controles
| PC | Celular |
|---|---|
| WASD moverse · Shift correr · Espacio saltar · C agacharse | Joystick izquierdo: moverse |
| Ratón apuntar · Clic disparar · Clic derecho mirilla | Joystick derecho: apuntar (dispara solo) |
| 1 / 2 / 3 / 4 o rueda: cambiar arma · R recargar · G canica | Botones: ARMA, ↻ recargar, ● canica, ▲ saltar, ▼ agacharse |
| Esc pausa | II pausa |

## Para desarrolladores
Es una página estática, sin paso de compilación:
- `index.html` y `css/style.css`: pantalla, menús y HUD.
- `js/game.js`: todo el juego (mapa, física, armas, bots, controles).
- `lib/peerjs.min.js`: conexión entre jugadores para el PvP online ([PeerJS](https://peerjs.com/) 1.5.5, se baja solo al entrar al modo online).
- `lib/babylon.js`: motor 3D [Babylon.js](https://www.babylonjs.com/) 7.54.3.
- `manifest.webmanifest`, `sw.js`, `icons/`: lo necesario para instalarlo como app.

Para probar en tu computadora: `python3 -m http.server` dentro de la carpeta y abre `http://localhost:8000`.
