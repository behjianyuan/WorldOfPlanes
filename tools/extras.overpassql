[out:json][timeout:90];
(
way[highway~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|unclassified|residential|service|raceway)$"](2.675,101.630,2.815,101.775);
way[railway~"^(rail|light_rail|monorail)$"](2.675,101.630,2.815,101.775);
way[amenity=parking](2.675,101.630,2.815,101.775);
way[landuse~"^(forest|orchard|plantation|farmland|grass|meadow|industrial|commercial|retail|residential)$"](2.675,101.630,2.815,101.775);
way[natural~"^(wood|scrub)$"](2.675,101.630,2.815,101.775);
relation[landuse~"^(forest|orchard|plantation|farmland)$"](2.675,101.630,2.815,101.775);
relation[natural=wood](2.675,101.630,2.815,101.775);
way[leisure~"^(track|stadium|pitch|golf_course)$"](2.675,101.630,2.815,101.775);
way[man_made~"^(storage_tank|tower|mast)$"](2.675,101.630,2.815,101.775);
way[building=grandstand](2.675,101.630,2.815,101.775);
way[power=line](2.675,101.630,2.815,101.775);
);
out tags geom;
