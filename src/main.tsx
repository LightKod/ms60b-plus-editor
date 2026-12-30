import { render } from "preact";
import { LogLevel, setLogLevel } from "./vendor/zoom-explorer/Logger.js";
import { App } from "./ui/App";
import "./style.css";

// The driver logs every MIDI message by default. Add ?log to the address to see them.
setLogLevel(location.search.includes("log") ? LogLevel.All : LogLevel.Error);
render(<App />, document.getElementById("app")!);
