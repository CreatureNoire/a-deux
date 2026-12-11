/* The two mint-edged rings are drawn locally. The entrance never waits for a network asset. */
(() => {
  'use strict';

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const tau = Math.PI * 2;
  let finishOpening;

  const vertexSource = `
    attribute vec3 position, normal;
    uniform vec3 turn, center, otherTurn, otherCenter;
    uniform float aspect, roll;
    varying vec3 surface, local, profile, world, partner;
    mat2 rotate(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }
    vec3 pose(vec3 v) {
      v.yz = rotate(turn.x) * v.yz;
      v.xz = rotate(turn.y) * v.xz;
      v.xy = rotate(turn.z) * v.xy;
      return v;
    }
    void main() {
      local = position;
      profile = normal;
      surface = pose(normal);
      surface.xy = rotate(roll) * surface.xy;
      vec3 p = pose(position) + center;
      partner = p-otherCenter;
      partner.xy = rotate(-otherTurn.z) * partner.xy;
      partner.xz = rotate(-otherTurn.y) * partner.xz;
      partner.yz = rotate(-otherTurn.x) * partner.yz;
      p.xy = rotate(roll) * p.xy;
      world = p;
      float distance = 7.6 - p.z;
      gl_Position = vec4(p.x * 6.85 / aspect, p.y * 6.85, 2.0 - 1.65*p.z, distance);
    }`;

  const fragmentSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    uniform vec3 clay;
    uniform sampler2D stamp;
    uniform float gleam;
    varying vec3 surface, local, profile, world, partner;
    void main() {
      vec3 n = normalize(surface);
      vec3 light = normalize(vec3(-2.2 + gleam*0.55, 2.8, 3.25)-world);
      float shine = max(dot(n, light), 0.0);
      float contact = max(abs(partner.z)-0.115, abs(length(partner.xy)-0.765)-0.237);
      float shade = mix(0.69,1.0,smoothstep(0.0,0.48,contact));
      vec3 color = clay * (0.57 + 0.57*shine) * shade;
      color += vec3(0.17,0.14,0.12) * pow(max(dot(n, normalize(light + vec3(0,0,1))), 0.0), 14.0);
      color += vec3(0.07,0.06,0.12) * pow(1.0-abs(n.z),2.0);
      float wall = 1.0-smoothstep(0.05,0.75,abs(profile.z));
      float fluting = cos(atan(local.y,local.x)*88.0);
      color *= 1.0+wall*(0.104*fluting-0.032);
      if (abs(profile.z)>0.96) {
        vec2 uv = vec2(0.5+local.x*0.5, 0.5-local.y*0.5);
        float engraving = texture2D(stamp, uv).a;
        float lip = texture2D(stamp, uv+vec2(0.0016,0.0026)).a;
        color = color*(1.0-engraving*0.34) + vec3(0.17,0.14,0.14)*max(lip-engraving,0.0);
      }
      float grain = fract(sin(dot(mod(gl_FragCoord.xy,311.0),vec2(12.9898,4.1414))) * 43758.5453);
      color += (grain-0.5)*0.016;
      gl_FragColor = vec4(color,1.0);
    }`;

  function coinMesh() {
    // Cross-section from the back face around the outside rim and into the central hole.
    const profile = [[.555,-.112],[.969,-.112],[1,-.083],[1,.083],[.969,.112],[.555,.112],[.527,.084],[.527,-.084]];
    const segments = 144;
    const vertices = [];
    for (let edge=0; edge<profile.length; edge++) {
      const a = profile[edge], b = profile[(edge+1)%profile.length];
      const length = Math.hypot(b[1]-a[1],b[0]-a[0]);
      const radial = (b[1]-a[1])/length, axial = (a[0]-b[0])/length;
      function point(section,angle) {
        const x=Math.cos(angle), y=Math.sin(angle);
        vertices.push(section[0]*x, section[0]*y, section[1], radial*x, radial*y, axial);
      }
      for (let i=0; i<segments; i++) {
        const from=tau*i/segments, to=tau*(i+1)/segments;
        point(a,from); point(a,to); point(b,to);
        point(a,from); point(b,to); point(b,from);
      }
    }
    return new Float32Array(vertices);
  }

  function mintStamp(gl,initial) {
    const size = 512, mid = size/2;
    const canvas = document.createElement('canvas');
    canvas.width=size; canvas.height=size;
    const ink=canvas.getContext('2d');
    ink.translate(mid,mid);
    ink.strokeStyle='white'; ink.fillStyle='white';
    for (const radius of [.585,.915,.939]) {
      ink.beginPath(); ink.lineWidth=radius>.93?2:1.75;
      ink.arc(0,0,mid*radius,0,tau); ink.stroke();
    }
    for (let i=0; i<64; i++) {
      ink.save(); ink.rotate(tau*i/64);
      ink.fillRect(-1.3,mid*.868,2.6,i%4===0?7:3.3);
      ink.restore();
    }
    ink.textAlign='center'; ink.textBaseline='middle';
    ink.font='italic bold 60px Georgia, serif';
    ink.fillText(initial,0,-mid*.747+2);
    for (let side of [-1,1]) {
      ink.save(); ink.translate(side*mid*.75,0); ink.rotate(Math.PI/4);
      ink.fillRect(-4.2,-4.2,8.4,8.4); ink.restore();
    }
    ink.lineWidth=2.5;
    for (let offset=-1; offset<=1; offset++) {
      ink.beginPath(); ink.arc(offset*9,mid*.74,1.5,0,tau); ink.stroke();
    }
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    return texture;
  }

  function sculpture(canvas) {
    const gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,stencil:false,powerPreference:'low-power'});
    if (!gl) return null;
    const program=gl.createProgram();
    for (const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]) {
      const shader=gl.createShader(type);
      gl.shaderSource(shader,source); gl.compileShader(shader);
      gl.attachShader(program,shader); gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program,gl.LINK_STATUS)) { gl.deleteProgram(program); return null; }
    gl.useProgram(program);
    const attributes=coinMesh();
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer); gl.bufferData(gl.ARRAY_BUFFER,attributes,gl.STATIC_DRAW);
    for (const [name,offset] of [['position',0],['normal',12]]) {
      const location=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location,3,gl.FLOAT,false,24,offset);
    }
    const uniforms={};
    for (const name of ['turn','center','otherTurn','otherCenter','clay','gleam','aspect','roll']) uniforms[name]=gl.getUniformLocation(program,name);
    const mints=['J','A'].map(initial=>mintStamp(gl,initial));
    const colors=[[.66,.53,.92],[.98,.55,.405]];
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(0,0,0,0);
    function resize() {
      const box=canvas.getBoundingClientRect();
      const resolution=Math.min(devicePixelRatio||1,2);
      canvas.width=Math.max(1,Math.round(box.width*resolution));
      canvas.height=Math.max(1,Math.round(box.height*resolution));
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.uniform1f(uniforms.aspect,canvas.width/canvas.height);
    }
    resize();
    return {
      resize,
      draw(animation) {
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform1f(uniforms.gleam,animation.light);
        gl.uniform1f(uniforms.roll,-.38+animation.drift*.047);
        const coins=[animation.left,animation.right].map((travel,i)=>{
          const sign=i===0?-1:1;
          return {
            center:[sign*(.49+travel*.6),sign*travel*.14,sign*.028],
            turn:[i===0?.71+travel*.62:-.86-travel*.91,.15+sign*travel*.76,sign*travel*.54]
          };
        });
        for (let i=0;i<2;i++) {
          gl.uniform3fv(uniforms.center,coins[i].center);
          gl.uniform3fv(uniforms.turn,coins[i].turn);
          gl.uniform3fv(uniforms.otherCenter,coins[1-i].center);
          gl.uniform3fv(uniforms.otherTurn,coins[1-i].turn);
          gl.uniform3fv(uniforms.clay,colors[i]);
          gl.bindTexture(gl.TEXTURE_2D,mints[i]);
          gl.drawArrays(gl.TRIANGLES,0,attributes.length/6);
        }
      },
      dispose() {
        mints.forEach(texture=>gl.deleteTexture(texture));
        gl.deleteBuffer(buffer); gl.deleteProgram(program);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    };
  }

  function play() {
    if (finishOpening || document.hidden || !document.body || reduced.matches ||
        !getComputedStyle(document.documentElement).getPropertyValue('--adeux-opening-ready').trim()) return false;
    const scene=document.createElement('div');
    scene.id='adeux-opening';
    scene.innerHTML='<button class="intro-skip" type="button" aria-label="Passer l’animation">Passer</button><div class="intro-lockup" aria-hidden="true"><div class="intro-sculpture"><div class="intro-fallback"><i class="intro-ring"></i><i class="intro-ring"></i></div><canvas></canvas></div><div class="intro-type"><span>à </span><span>deux</span><span class="intro-stop">.</span></div></div>';
    const before=document.activeElement;
    const skip=scene.querySelector('button');
    const canvas=scene.querySelector('canvas');
    const fallback=scene.querySelector('.intro-fallback');
    const word=scene.querySelectorAll('.intro-type span');
    const pose={left:1.22,right:1.15,light:0,drift:1};
    let art, timeline, timeout;
    function finish() {
      if (finishOpening!==finish) return;
      finishOpening=null;
      clearTimeout(timeout);
      window.removeEventListener('resize',resize);
      window.removeEventListener('pagehide',finish);
      document.removeEventListener('visibilitychange',visibility);
      document.removeEventListener('keydown',keyDown,true);
      document.removeEventListener('focusin',outsideFocus);
      reduced.removeEventListener?.('change',preference);
      const restore=scene.contains(document.activeElement) && before?.isConnected && before!==document.body;
      scene.remove();
      if (restore) before.focus({preventScroll:true});
      timeline?.kill(); art?.dispose();
    }
    function keyDown(event) { if (event.key==='Escape') { event.preventDefault(); finish(); } }
    function outsideFocus(event) { if (!scene.contains(event.target)) finish(); }
    function visibility() { if (document.hidden) finish(); }
    function preference() { if (reduced.matches) finish(); }
    function resize() { art?.resize(); art?.draw(pose); }
    finishOpening=finish;
    try {
      document.body.prepend(scene);
      skip.addEventListener('click',finish);
      document.addEventListener('keydown',keyDown,true);
      document.addEventListener('focusin',outsideFocus);
      document.addEventListener('visibilitychange',visibility);
      window.addEventListener('pagehide',finish);
      reduced.addEventListener?.('change',preference);
      window.addEventListener('resize',resize);
      // A stalled graphics driver or interrupted animation must never leave a cover over the app.
      timeout=setTimeout(finish,3100);
      const gsap=window.gsap;
      if (!gsap) { clearTimeout(timeout); timeout=setTimeout(finish,480); return true; }
      try { art=sculpture(canvas); } catch { /* The CSS rings are already on screen. */ }
      if (art) {
        art.draw(pose); fallback.hidden=true;
        canvas.addEventListener('webglcontextlost',()=>{ fallback.hidden=false; },{once:true});
      }
      timeline=gsap.timeline({defaults:{ease:'power3.out'},onUpdate:()=>art?.draw(pose),onComplete:finish});
      timeline.to(pose,{left:-.055,duration:.91},0)
        .to(pose,{right:-.075,duration:.90},.09)
        .to(pose,{left:0,right:0,duration:.46,ease:'sine.inOut'},1)
        .to(pose,{drift:0,duration:1.66,ease:'sine.out'},.08)
        .to(pose,{light:1,duration:.83,ease:'sine.inOut'},.32)
        .from(word,{yPercent:36,opacity:0,stagger:.07,duration:.54},.85)
        .from(scene.querySelector('.intro-stop'),{scale:.65,duration:.46,ease:'back.out(1.6)'},1.08)
        .to(scene,{opacity:0,duration:.35,ease:'power1.inOut'},2.14);
      if (!art) {
        timeline.from(fallback.children[0],{xPercent:-48,rotation:-92,duration:.91},0)
          .from(fallback.children[1],{xPercent:48,rotation:32,duration:.91},.08);
      }
      return true;
    } catch { finish(); return false; }
  }

  window.ADeuxOpening=Object.freeze({play});
})();
