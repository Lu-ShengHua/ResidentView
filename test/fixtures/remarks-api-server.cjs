"use strict";
process.env.RESIDENTVIEW_SKIP_LISTEN = "true";
const { server } = require("../../server");
server.listen(0, "127.0.0.1", () => process.send({ port: server.address().port }));
process.on("message", message => { if (message === "close") server.close(() => process.exit(0)); });
