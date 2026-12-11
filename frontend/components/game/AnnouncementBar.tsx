"use client";

import { useEffect } from "react";

export default function AnnouncementBar() {
    useEffect(() => {
        if (document.getElementById("better-stack-announcement-script")) {
            return;
        }

        const script = document.createElement("script");
        script.id = "better-stack-announcement-script";
        script.src =
            "https://incidents.betterstack.com/widgets/announcement.js";
        script.dataset.id = "284594";
        script.async = true;

        document.body.appendChild(script);
    }, []);

    return null;
}
