"""Domain trust classification.

These lists are a starting point. Extend them for your audience/region
(e.g. add Indian fact-checkers and national outlets). Keep them in sync
with a source you can defend, such as published media-bias/credibility ratings.
"""

from urllib.parse import urlparse

MOST_TRUSTED = {
    # Fact-checkers
    "snopes.com", "factcheck.org", "politifact.com", "fullfact.org",
    "boomlive.in", "altnews.in", "factly.in", "newschecker.in",
    "reuters.com", "apnews.com", "afp.com", "factcheck.afp.com",
    # Wire services / public broadcasters / major papers
    "bbc.com", "bbc.co.uk", "npr.org", "pbs.org", "theguardian.com",
    "nytimes.com", "washingtonpost.com", "wsj.com", "ft.com", "economist.com",
    "thehindu.com", "indianexpress.com", "ptinews.com", "dw.com",
    "aljazeera.com", "abc.net.au", "cbc.ca",
    # Science / health bodies
    "who.int", "cdc.gov", "nih.gov", "nature.com", "science.org",
    "thelancet.com", "nasa.gov", "un.org",
}

MODERATELY_TRUSTED = {
    "cnn.com", "nbcnews.com", "cbsnews.com", "usatoday.com", "bloomberg.com",
    "forbes.com", "time.com", "newsweek.com", "politico.com", "axios.com",
    "hindustantimes.com", "timesofindia.indiatimes.com", "ndtv.com",
    "indiatoday.in", "livemint.com", "scroll.in", "thewire.in", "theprint.in",
    "news18.com", "firstpost.com", "deccanherald.com", "telegraphindia.com",
    "wikipedia.org", "britannica.com", "sky.com", "independent.co.uk",
    "foxnews.com", "msnbc.com", "huffpost.com",
}

LEAST_TRUSTED = {
    # Known satire / clickbait / frequent misinformation sources.
    "theonion.com", "babylonbee.com", "worldnewsdailyreport.com",
    "naturalnews.com", "infowars.com", "beforeitsnews.com", "yournewswire.com",
    "newspunch.com", "realfarmacy.com", "dailybuzzlive.com", "abcnews.com.co",
    "opindia.com", "postcard.news",
}

# Platforms where anyone can post: never treated as authoritative.
USER_GENERATED = {
    "facebook.com", "twitter.com", "x.com", "instagram.com", "tiktok.com",
    "reddit.com", "quora.com", "medium.com", "blogspot.com", "wordpress.com",
    "substack.com", "telegram.org", "t.me", "whatsapp.com", "pinterest.com",
}


def get_domain(url: str) -> str:
    host = (urlparse(url).hostname or "").lower()
    return host[4:] if host.startswith("www.") else host


def _matches(domain: str, bucket: set[str]) -> bool:
    return any(domain == d or domain.endswith("." + d) for d in bucket)


def classify_domain(url: str) -> str:
    domain = get_domain(url)
    if not domain:
        return "unrated"
    if _matches(domain, LEAST_TRUSTED) or _matches(domain, USER_GENERATED):
        return "least_trusted"
    if _matches(domain, MOST_TRUSTED):
        return "most_trusted"
    # Government and university domains (.gov, .gov.in, .nic.in, .edu, .ac.uk ...)
    if (
        domain.endswith(".gov")
        or ".gov." in domain
        or domain.endswith(".nic.in")
        or domain.endswith(".edu")
        or ".edu." in domain
        or ".ac." in domain
    ):
        return "most_trusted"
    if _matches(domain, MODERATELY_TRUSTED):
        return "moderately_trusted"
    return "unrated"


# Weight each tier carries when computing the evidence score.
TIER_WEIGHT = {
    "most_trusted": 1.0,
    "moderately_trusted": 0.6,
    "unrated": 0.35,
    "least_trusted": 0.15,
}
