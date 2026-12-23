### Added

- `Policy.destination_kinds(person)`: the channels a person may add a destination of (`["teams"]`), offered by the window and checked again by the server. All of them by default. The « Destinations » button stays for whoever has one.
- `Policy.schedule_time_step(person)`: the step of the time of a schedule, in minutes, that of your scheduler. The field goes by it and the server checks it; a schedule kept with another time runs until it is changed. `GET api/artifacts/{id}/schedules` gives it as `time_step`.

### Fixed

- Rendering a page with a `<script type="dashboard">` failed on Windows.

### Changed: the library of `create_chat_app` is under its version

The files are at `static/<version>/`, kept for good by the browser (`Cache-Control: public, max-age=31536000, immutable`): opening the page asks the server for none of them, and a new version has a new address. A page open while the server is updated goes on loading its files. The page of the kit needs nothing. A page of yours changes its two addresses; without the version, the answer is a 404 that says what to write.

``` python
# Before
f"{base}static/chat.css", f"{base}static/bi-components-chat.js"

# After
from bi_components import __version__
f"{base}static/{__version__}/chat.css", f"{base}static/{__version__}/bi-components-chat.js"
```
