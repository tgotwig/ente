# deploy

1. Run `task test`.
2. Run `task deploy`. It builds the photos page in Docker on the Mac, copies the image to the Pi and restarts `ente-web` there.
3. Reload the photos page and test the change.

The first build takes a few minutes, later ones about one minute.

## Look at a change before the deploy

1. Run `task`. It opens http://localhost:3000, with the real server and the real photos.
2. Log in with the data from the `/sso` page of the server.
3. Run `task stop` at the end.

## Mac app

Needs Rust, Node, Docker and an Apple developer certificate (a free account is enough).

1. Run `task deploy-mac`. It builds the app, closes Ente and replaces `/Applications/ente.app`. The login and all settings stay.
2. After the first time, macOS asks for the password of the Mac, because the stock app has saved the login. Click **Always Allow**.

If macOS doesn't let the terminal replace the app, allow it in **System Settings → Privacy & Security → App Management**.

The app has no updates of its own. To go back, install the [stock app](https://ente.com/download) again.

## Get the newest version of Ente

1. Run `git pull`. It puts our commits on top of the newest version.
2. Run `task test`, `task deploy` and `task deploy-mac`.
3. Run `git push --force-with-lease`.
