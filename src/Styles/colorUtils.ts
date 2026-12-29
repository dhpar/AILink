function HSLToHex(h:number,s:number,l:number) {
    s /= 100;
    l /= 100;

    let c = (1 - Math.abs(2 * l - 1)) * s,
        x = c * (1 - Math.abs((h / 60) % 2 - 1)),
        m = l - c/2,
        r:number | string = 0,
        g:number | string = 0, 
        b:number | string = 0; 
    const bellow60 = h < 60;
    const between60And120 = 60 <= h && h < 120;
    const between120And180 = 120 <= h && h < 180;
    const between180And240 = 180 <= h && h < 240;
    const between240And300 = 240 <= h && h < 300;
    const between300And360 = 300 <= h && h < 360;
 
    if (bellow60) {
        r = c; g = x; b = 0;
    } else if (between60And120) {
        r = x; g = c; b = 0;
    } else if (between120And180) {
        r = 0; g = c; b = x;
    } else if (between180And240) {
        r = 0; g = x; b = c;
    } else if (between240And300) {
        r = x; g = 0; b = c;
    } else if (between300And360) {
        r = c; g = 0; b = x;
    }
    // Having obtained RGB, convert channels to hex
    r = Math.round((r + m) * 255);
    g = Math.round((g + m) * 255);
    b = Math.round((b + m) * 255);

    // Prepend 0s, if necessary
    if (r.toString(16).length == 1)
        r = "0" + r;
    if (g.toString(16).length == 1)
        g = "0" + g;
    if (b.toString(16).length == 1)
        b = "0" + b;

    return "#" + r + g + b;   
}

export { HSLToHex };