# Test media

`movie.webm` is the 10-second Big Buck Bunny test clip distributed by Playwright:
https://github.com/microsoft/playwright/blob/main/tests/assets/movie.webm

Its embedded metadata credits Blender Foundation (2008) and Janus Bager Kristensen (2013), with composer Sacha Goedegebure, for Big Buck Bunny, Sunflower version. It states Creative Commons Attribution 3.0: https://creativecommons.org/licenses/by/3.0/ (source project: http://bbb3d.renderfarming.net). The file is an upstream test excerpt; it has not been edited by this project. This separate license must be preserved; the project's 0BSD license does not apply to this video.

Used only for browser playback tests. It is not included in the extension ZIP.

`feed.html` is synthetic test data representing old Reddit's DOM structure. Gallery text and media destinations are fixture examples, not a captured user's feed. The Shorts test uses a synthetic video ID and intercepted content; it does not request a real YouTube video.

`legacy-player.html` is a small, dependency-free simulation of the independent playback model and action-based control contract observed in Reddit's standalone player. Unlike the generic regular/shadow players, it deliberately ignores native media pause events. It protects single-click play/pause/resume through both the button and video surface. The fix was also validated separately during development with Reddit's actual player and video stream. No captured Reddit bundle or signed media URL is included here.
