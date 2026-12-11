/* Engraved elven bands are drawn locally. Title and rings appear together, without a network dependency. */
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
    uniform vec3 metal;
    uniform sampler2D stamp;
    uniform float gleam;
    varying vec3 surface, local, profile, world, partner;
    void main() {
      vec3 n = normalize(surface);
      vec3 light = normalize(vec3(-2.2 + gleam*0.55, 2.8, 3.25)-world);
      float shine = max(dot(n, light), 0.0);
      float contact = max(abs(partner.z)-0.085, abs(length(partner.xy)-0.9125)-0.0875);
      float shade = mix(0.62,1.0,smoothstep(0.0,0.35,contact));
      vec3 color = metal * (0.38 + 0.74*shine) * shade;
      color += vec3(0.59,0.55,0.38) * pow(max(dot(n, normalize(light + vec3(0,0,1))), 0.0), 32.0);
      color += vec3(0.19,0.25,0.19) * pow(1.0-abs(n.z),3.0);
      float wall = 1.0-smoothstep(0.05,0.75,abs(profile.z));
      float vine = sin(atan(local.y,local.x)*16.0+local.z*24.0);
      color *= 1.0-wall*(0.022+0.022*vine);
      if (abs(profile.z)>0.96) {
        vec2 uv = vec2(0.5+local.x*0.5, 0.5-local.y*0.5);
        float engraving = texture2D(stamp, uv).a;
        float lip = texture2D(stamp, uv+vec2(0.0016,0.0026)).a;
        color = color*(1.0-engraving*0.52) + vec3(0.45,0.43,0.30)*max(lip-engraving,0.0);
      }
      float grain = fract(sin(dot(mod(gl_FragCoord.xy,311.0),vec2(12.9898,4.1414))) * 43758.5453);
      color += (grain-0.5)*0.009;
      gl_FragColor = vec4(color,1.0);
    }`;

  function elvenMesh() {
 const segments=256,cornerSteps=6,bevel=.022;
 const inner=.825,outer=1,halfDepth=.085;
 const centers=[[outer-bevel,halfDepth-bevel],[inner+bevel,halfDepth-bevel],[inner+bevel,-halfDepth+bevel],[outer-bevel,-halfDepth+bevel]];
 const profile=[];
 for(let quarter=0;quarter<4;quarter++)for(let step=0;step<=cornerSteps;step++){
  const angle=(quarter+step/cornerSteps)*Math.PI/2,nr=Math.cos(angle),nz=Math.sin(angle);
  profile.push([centers[quarter][0]+bevel*nr,centers[quarter][1]+bevel*nz,nr,nz]);
 }
 const circle=Array.from({length:segments+1},(_,i)=>[Math.cos(tau*i/segments),Math.sin(tau*i/segments)]);
 const vertices=new Float32Array(profile.length*segments*36);let offset=0;
 function point(section,index){const [x,y]=circle[index];vertices[offset++]=section[0]*x;vertices[offset++]=section[0]*y;vertices[offset++]=section[1];vertices[offset++]=section[2]*x;vertices[offset++]=section[2]*y;vertices[offset++]=section[3];}
 for(let edge=0;edge<profile.length;edge++){const a=profile[edge],b=profile[(edge+1)%profile.length];for(let i=0;i<segments;i++){point(a,i);point(a,i+1);point(b,i+1);point(a,i);point(b,i+1);point(b,i);}}
 return vertices;
}

  function elvenStamp(gl,variant) {
    const size = 1024, mid = size/2;
    const canvas = document.createElement('canvas');
    canvas.width=size; canvas.height=size;
    const ink=canvas.getContext('2d');
    ink.translate(mid,mid);
    ink.strokeStyle='white'; ink.fillStyle='white';
    ink.lineJoin='round'; ink.lineCap='round';
    // Two fine borders enclose a continuous vine of individually drawn leaves.
    for (const radius of [.86,.965]) {
      ink.beginPath(); ink.lineWidth=2;
      ink.arc(0,0,mid*radius,0,tau); ink.stroke();
    }
    const repeats=24;
    for (let i=0; i<repeats; i++) {
      ink.save(); ink.rotate(tau*i/repeats+variant*.065);
      ink.translate(0,-mid*.912);
      ink.lineWidth=2.8;
      ink.beginPath(); ink.moveTo(-49,0);
      ink.bezierCurveTo(-22,-16,22,16,49,0); ink.stroke();
      for (const side of [-1,1]) {
        ink.save(); ink.scale(side,side);
        ink.beginPath(); ink.moveTo(-2,0);
        ink.bezierCurveTo(8,-18,23,-19,30,-15);
        ink.bezierCurveTo(22,-6,9,-3,-2,0); ink.stroke();
        ink.beginPath(); ink.moveTo(2,-2); ink.quadraticCurveTo(15,-9,24,-13); ink.stroke();
        ink.restore();
      }
      ink.restore();
    }
    // Four tiny star settings interrupt the vine, like engraved jeweller's marks.
    for (let i=0; i<4; i++) {
      ink.save(); ink.rotate(tau*i/4+variant*.065);
      ink.translate(0,-mid*.912);
      ink.clearRect(-12,-19,24,38);
      ink.lineWidth=2.2;
      ink.beginPath(); ink.moveTo(0,-18); ink.quadraticCurveTo(3,-3,10,0);
      ink.quadraticCurveTo(3,3,0,18); ink.quadraticCurveTo(-3,3,-10,0);
      ink.quadraticCurveTo(-3,-3,0,-18); ink.stroke();
      ink.restore();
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
    const attributes=elvenMesh();
    const buffer=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer); gl.bufferData(gl.ARRAY_BUFFER,attributes,gl.STATIC_DRAW);
    for (const [name,offset] of [['position',0],['normal',12]]) {
      const location=gl.getAttribLocation(program,name);
      gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location,3,gl.FLOAT,false,24,offset);
    }
    const uniforms={};
    for (const name of ['turn','center','otherTurn','otherCenter','metal','gleam','aspect','roll']) uniforms[name]=gl.getUniformLocation(program,name);
    const engravings=[0,1].map(variant=>elvenStamp(gl,variant));
    const colors=[[.87,.72,.43],[.73,.81,.72]];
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
        const rings=[animation.left,animation.right].map((travel,i)=>{
          const sign=i===0?-1:1;
          return {
            center:[sign*(.49+travel*.6),sign*travel*.14,sign*.028],
            turn:[i===0?.71+travel*.62:-.86-travel*.91,.15+sign*travel*.76,sign*travel*.54]
          };
        });
        for (let i=0;i<2;i++) {
          gl.uniform3fv(uniforms.center,rings[i].center);
          gl.uniform3fv(uniforms.turn,rings[i].turn);
          gl.uniform3fv(uniforms.otherCenter,rings[1-i].center);
          gl.uniform3fv(uniforms.otherTurn,rings[1-i].turn);
          gl.uniform3fv(uniforms.metal,colors[i]);
          gl.bindTexture(gl.TEXTURE_2D,engravings[i]);
          gl.drawArrays(gl.TRIANGLES,0,attributes.length/6);
        }
      },
      dispose() {
        engravings.forEach(texture=>gl.deleteTexture(texture));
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
    scene.innerHTML='<button class="intro-skip" type="button" aria-label="Passer l’animation">Passer</button><div class="intro-lockup" aria-hidden="true"><div class="intro-sculpture"><div class="intro-fallback"><i class="intro-ring"></i><i class="intro-ring"></i></div><canvas></canvas></div><div class="intro-type"><span>A-deux</span></div><div class="intro-ornament"><i></i><b>✧</b><i></i></div><p class="intro-caption">JASON &amp; AURORE</p></div>';
    const before=document.activeElement;
    const skip=scene.querySelector('button');
    const canvas=scene.querySelector('canvas');
    const fallback=scene.querySelector('.intro-fallback');
    const word=scene.querySelectorAll('.intro-type span');
    const pose={left:.42,right:.38,light:0,drift:1};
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
        .from(word,{y:9,scale:.98,duration:.91},0)
        .to(scene,{opacity:0,duration:.35,ease:'power1.inOut'},2.14);
      if (!art) {
        timeline.from(fallback.children[0],{xPercent:-18,rotation:-48,duration:.91},0)
          .from(fallback.children[1],{xPercent:18,rotation:-15,duration:.91},0);
      }
      return true;
    } catch { finish(); return false; }
  }

  window.ADeuxOpening=Object.freeze({play});
})();

