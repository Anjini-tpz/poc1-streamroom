#version 0.4 2026/2/10
 #add motor speed animation plot
#version 0.3 2026/1/21
 #change to multi-thread to improve performance(no data loss)
#version 0.2 2026/1/14
 #get time from Motor model
#version 0.1 2025/12/04
  #axis,layout modify2025/12/04
  #default server ipaddress is changed to "localhost"
  #Improved display speed and abnormal stopping issues; added X-axis and Y-axis labels.(2025/12/03)
  #used for Cheetah model motor control real time graph tracking(2025/12/02)


import socket
import threading
#import queue
import time
import matplotlib  

import matplotlib.pyplot as plt
from matplotlib.ticker import MultipleLocator
import matplotlib.animation as animation

import numpy as np
import matplotlib.animation as animation
from IPython.display import HTML

matplotlib.use('TkAgg')

X0_max = 2040
X0, Y01, Y02, Y03, Y11, Y12, Y13 = [], [], [], [], [], [], [] 
SV_ADDRESS = "localhost"
theta0 = 0
speed0 = 0
lb_flg = 0

#fig=plt.figure(figsize=(11.87,4.8))
fig=plt.figure(figsize=(5.5, 5.5), dpi=100)
fig.canvas.manager.set_window_title("MPlot")

fig.suptitle('Cheetah1_0a motor control monitor',fontsize=12,color='Magenta',fontweight='bold')
plt.subplots_adjust(hspace=0.4)
ax1=plt.subplot2grid((3,2),(0,0),colspan=2)
ax2=ax1.twinx()
ax3=plt.subplot2grid((3,2),(1,0),colspan=2)
ax1.xaxis.set_major_locator(MultipleLocator(200))
ax3.xaxis.set_major_locator(MultipleLocator(200))
ax4=plt.subplot2grid((3,2),(2,1))
pos=ax4.get_position()
ax4.set_position([pos.x0, pos.y0 -0.05, pos.width, pos.height])

sizes = [20, 20, 20, 20, 20]
explode = (0, 0, 0, 0, 0)  

chocopie,a,b, = ax4.pie(sizes, explode=explode,  autopct='', shadow=True, startangle=0)

ax1.grid(True)
ax1.set_xlim([0, X0_max])
ax3.set_xlim([0, X0_max])

ax1.grid(True)

ax3.grid(True)



class BaseClient(threading.Thread):
    def __init__(self, timeout:int=60, buffer:int=64):
        threading.Thread.__init__(self)

        self.msg_full = ''
        host:str=SV_ADDRESS
        port:int=5000
       
        self.server=(host,port)
        self.__timeout = timeout
        self.__buffer = buffer

               
        self.connect(self.server, socket.AF_INET, socket.SOCK_STREAM, 0)

    def connect(self, address, family:int, typ:int, proto:int):
        self.__address = address
        self.__socket = socket.socket(family, typ, proto)
        self.__socket.settimeout(self.__timeout)
        self.__socket.connect(self.__address)

    def run(self, message:str=""):
        flag = False
        while True:
            message_recv = self.__socket.recv(self.__buffer).decode('utf-8')
            self.received(message_recv)
            if flag:
                break
        try:
            self.__socket.shutdown(socket.SHUT_RDWR)
            self.__socket.close()
        except:
            pass

    def received(self, message:str):
        global X0_max, theta0, speed0
        self.msg_full += message
            
        if(self.msg_full[-1] == '\n'):
            msg_frame = self.msg_full[:-1]
            self.msg_full = ''
            
            str = msg_frame.split(',')
            iu = float(str[8])
            iv = float(str[9])
            iw = float(str[10])
            
            time = float(str[12])
            theta = float(str[13])
            speed = float(str[14])
            theta0 = theta
            speed0 = speed
            #print(time)
            if not time is None:
                if time > 2000:            
                    del X0[0]           
                    X0_max = X0[0] + 2040 
                    del Y01[0]           
                    del Y02[0]           
                    #del Y03[0]          
                    del Y11[0]           
                    del Y12[0]           
                    del Y13[0]           
                else:
                        X0_max = 2040        
                #print(len(X0))
                Y01.append(theta)                    
                Y02.append(speed)                    
                #Y03.append(torque)                  
                
                Y11.append(iu)                       
                Y12.append(iv)                       
                Y13.append(iw)                       
                
                X0.append(time) 
            
def myPlot(i, chocopie, a, b):
    global lb_flg

    if X0:
        try:
            ax1.cla()
            ax2.cla()
            ax3.cla()

            ax1.xaxis.set_major_locator(MultipleLocator(200))
            ax3.xaxis.set_major_locator(MultipleLocator(200))

            ax1.plot(X0, Y01, c="r", label='angle')   
            ax2.plot(X0, Y02, c="b", label='speed')   

            ax1.grid(True)
            ax1.set_xlim([X0[0], X0_max])

            ax3.plot(X0, Y11, c="b", label='IU')
            ax3.plot(X0, Y12, c="r", label='IV')
            ax3.plot(X0, Y13, c="g", label='IW')

            ax3.grid(True)
            ax3.set_xlim([X0[0], X0_max])


            ax1.set_xlabel("time[msec]")
            ax1.set_ylabel("angle[degree]")
            ax2.set_ylabel("speed[rpm]")

            ax3.set_xlabel("time[msec]")
            ax3.set_ylabel("3-phase current[A]")


            ax1.legend(loc="upper left")
            ax2.legend(loc="upper right")
            ax3.legend(loc="lower left")

            fig.canvas.draw()
            fig.canvas.flush_events()
        except Exception as e:
            print("Error in myPlot:", e)
            print("X0:", len(X0), "Y01:", len(Y01), "Y02:", len(Y02), "Y11:", len(Y11), "Y12:", len(Y12), "Y13:", len(Y13))

        if len(chocopie) > 0:
            ax4.cla()
            chocopie, a, b = ax4.pie(
                sizes,
                explode=explode,
                autopct='',
                shadow=True,
                startangle=theta0 * 44
            )
            ax4.set_title("speed = " + str(speed0)[:4] + " rpm")
          #  ax4.text(0,-1.2,f"speed = {speed0:.1f} rpm",ha='center',va='center',fontsize=12)


th1 = BaseClient()
th1.start()
try:
    self.__socket.shutdown(socket.SHUT_RDWR)
    self.__socket.close()
except:
    pass

ani = animation.FuncAnimation(fig, myPlot,fargs=[chocopie, a,b], interval=1, blit=False, cache_frame_data=False)
fig_manager = plt.get_current_fig_manager()
fig_manager.window.geometry("+1700+310")
plt.show()
